import { WledClient, type ConnStatus, type WsMessage } from './wled/client';
import { applyPatch, mainSegIndex } from './wled/patch';
import type { Presets, RGB, SegPatch, StatePatch, WledInfo, WledNode, WledSnapshot, WledState } from './wled/types';
import {
  DEFAULT_FAVS,
  SCENES,
  colorPatch,
  freePresetId,
  fxDefaults,
  lookKey,
  parseFxData,
  presetList,
  scenePatch,
  type SceneDef,
  type SliderKey,
} from './catalog';
import { whiteAt } from './color';
import { listsKey, localStore, readLists, writeLists } from './lists';
import { throttle } from './throttle';

export type Status = 'loading' | 'ready' | 'offline';

/** Another decoration on the same network (from WLED /json/nodes), with its sync membership. */
export interface Peer {
  ip: string;
  name: string;
  base: string;
  ok: boolean;
  on: boolean;
  linked: boolean;
}

const FAV_FILE = '/fav.json';
const SLIDER_KEYS: SliderKey[] = ['sx', 'ix', 'c1', 'c2', 'c3'];
/** Longest favourites list kept (the decoration accepts a 2 KB file from outside the home). */
const MAX_FAVS = 60;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** WLED keeps 32 bytes of a scene name and cuts the rest, even through the middle of a letter such as „ž“ (2 bytes). */
export function fitName(name: string, bytes = 32): string {
  const enc = new TextEncoder();
  let out = '';
  for (const ch of name.trim()) {
    if (enc.encode(out + ch).length > bytes) break;
    out += ch;
  }
  return out.trim();
}

/** What the scene editor puts back: the own scene that was on (if any), or the exact look. */
export interface Before {
  ps: number;
  look: StatePatch;
}

/** Live model of one WLED device. All writes are optimistic; the WebSocket echo reconciles. */
export class Device {
  status = $state<Status>('loading');
  /** "Only my account" is on and this page has no session (perkuno_lock.cpp answers 401). */
  locked = $state(false);
  conn = $state<ConnStatus>('closed');
  state = $state<WledState | null>(null);
  info = $state<WledInfo | null>(null);
  effects = $state<string[]>([]);
  palettes = $state<string[]>([]);
  fxdata = $state<string[]>([]);
  presets = $state<Presets>({});
  nodes = $state<WledNode[]>([]);
  peers = $state<Peer[]>([]);
  favs = $state<string[]>(DEFAULT_FAVS);
  sendError = $state(false);
  base = $state('');
  /** When the "off after…" timer ends (ms), from the time left the decoration reported. */
  timerEnd = $state(0);

  private client: WledClient | null = null;
  private holdUntil = 0;

  constructor(private makeClient: (base: string) => WledClient = (base) => new WledClient(base)) {}

  readonly hasSound = $derived(!!(this.state?.AudioReactive || this.info?.u?.AudioReactive));
  readonly seg = $derived(this.state ? this.state.seg[mainSegIndex(this.state)] : undefined);
  readonly name = $derived(this.info?.name?.trim() || 'WLED');
  readonly look = $derived(this.state ? lookKey(this.state, this.effects, this.palettes, this.presets) : '');
  /** True when this decoration tells the others to follow it (WLED UDP sync). */
  readonly syncOn = $derived(!!this.state?.udpn?.send);
  readonly together = $derived(this.syncOn ? 1 + this.peers.filter((p) => p.ok && p.linked).length : 1);

  async open(base: string): Promise<void> {
    this.client?.close();
    const c = this.makeClient(base);
    this.client = c;
    this.base = base;
    this.status = 'loading';
    this.locked = false;
    this.state = null;
    this.presets = {};
    this.nodes = [];
    this.peers = [];
    this.favs = DEFAULT_FAVS;
    let known = false;
    try {
      const all = await this.fetchAll(c);
      if (this.client !== c) return;
      this.info = all.info;
      this.effects = all.effects ?? [];
      this.palettes = all.palettes ?? [];
      this.fxdata = all.fxdata ?? [];
      known = !!all.fxdata;
      this.setState(all.state);
      this.status = 'ready';
    } catch (e) {
      if (this.client !== c) return;
      console.warn('WLED unreachable', base || location.host, e);
      this.locked = String(e).includes('HTTP 401');
      this.status = 'offline';
      return;
    }
    c.connect(
      (m) => this.onMessage(c, m),
      (s) => this.onConn(c, s),
    );
    // A busy controller occasionally returns a cut-off list; without it the tuning screen would guess the controls.
    const loadFx = (left: number): void => {
      c.getFxData()
        .then((d) => {
          if (this.client !== c) return;
          this.fxdata = d;
          if (this.info) writeLists(localStore(), { key: listsKey(this.info), effects: [...this.effects], palettes: [...this.palettes], fxdata: d }, this.info);
        })
        .catch((e) => {
          console.warn('fxdata', e);
          if (left > 0 && this.client === c) setTimeout(() => loadFx(left - 1), 1500);
        });
    };
    if (!known) loadFx(2);
    void this.loadPresets();
    void this.loadFavs();
    void this.loadPeers();
  }

  /** State, info and the lists; the lists come from this phone when the decoration runs a build it already knows. */
  private async fetchAll(c: WledClient): Promise<WledSnapshot & { fxdata?: string[] }> {
    const lists = readLists(localStore());
    if (!lists.length) return c.getAll();
    const si = await c.getStateInfo();
    const l = lists.find((x) => x.key === listsKey(si.info));
    return l ? { ...si, effects: l.effects, palettes: l.palettes, fxdata: l.fxdata } : c.getAll();
  }

  /** State that came from the decoration (not a local guess): it also says how much time the timer has left. */
  private setState(s: WledState): void {
    this.state = s;
    if (s.nl?.on) this.timerEnd = Date.now() + (s.nl.rem > 0 ? s.nl.rem : s.nl.dur * 60) * 1000;
  }

  /** The page is in front again (phone unlocked, app reopened). */
  wake(): void {
    this.client?.wake();
  }

  private onMessage(c: WledClient, m: WsMessage): void {
    if (this.client !== c) return;
    if (m.info) this.info = m.info;
    if (m.state) {
      // While a slider is moving, keep the local values so the thumb does not jump back.
      if (this.state && Date.now() < this.holdUntil) {
        const local = this.state;
        const segs = m.state.seg.map((s) => {
          const l = local.seg.find((x) => x.id === s.id);
          return l ? { ...s, sx: l.sx, ix: l.ix, c1: l.c1, c2: l.c2, c3: l.c3 } : s;
        });
        this.setState({ ...m.state, bri: local.bri, on: local.on, seg: segs });
      } else {
        this.setState(m.state);
      }
      if (this.status !== 'ready') this.status = 'ready';
    }
  }

  private onConn(c: WledClient, s: ConnStatus): void {
    if (this.client !== c) return;
    this.conn = s === 'lost' ? 'closed' : s;
    if (s === 'lost') this.status = 'offline';
    if (s === 'closed') {
      c.getJson<WledState>('/json/state')
        .then((st) => this.client === c && (this.setState(st), (this.status = 'ready')))
        .catch(() => this.client === c && (this.status = 'offline'));
    }
  }

  /** Settings file of the decoration (timers, clock) – the schedule lives there. */
  async getCfg<T = Record<string, unknown>>(): Promise<T | null> {
    for (let i = 0; i < 3 && this.client; i++) {
      if (i) await sleep(500);
      try {
        return await this.client.getJson<T>('/json/cfg');
      } catch (e) {
        console.warn('cfg', e);
      }
    }
    return null;
  }
  async saveSchedule(cfgPatch: unknown, store: unknown[]): Promise<boolean> {
    const c = this.client;
    if (!c) return false;
    try {
      await c.postJson('/json/state', { perkuno: { store } });
      await c.postJson('/json/cfg', cfgPatch);
      await this.loadPresets();
      return true;
    } catch (e) {
      console.warn('schedule', e);
      return false;
    }
  }

  /** Reads the scene list. False = the list is not known (never save over it then). */
  async loadPresets(tries = 3): Promise<boolean> {
    const c = this.client;
    if (!c) return false;
    for (let i = 0; i < tries; i++) {
      if (i) await sleep(700); // a busy controller refuses or cuts an answer now and then
      if (this.client !== c) return false;
      try {
        const p = await c.getPresets();
        if (this.client !== c) return false;
        this.presets = p;
        return true;
      } catch (e) {
        if (String(e).includes('HTTP 404')) return true; // a fresh device has no presets.json yet
        console.warn('presets', e);
      }
    }
    return false;
  }

  retry(): void {
    void this.open(this.base);
  }

  // ── Control from outside the home (fw 0.6.0+): these three switches work on the home network only ──

  async refreshInfo(): Promise<void> {
    const c = this.client;
    if (!c) return;
    try {
      const info = await c.getJson<WledInfo>('/json/info');
      if (this.client === c) this.info = info;
    } catch (e) {
      console.warn('info', e);
    }
  }

  private async remoteCmd(cmd: { remote?: boolean; pair?: boolean; unlink?: boolean }): Promise<boolean> {
    const c = this.client;
    if (!c) return false;
    try {
      await c.postJson('/json/state', { perkuno: cmd });
      this.sendError = false;
      return true;
    } catch (e) {
      console.warn('remote', e);
      this.sendError = true;
      return false;
    } finally {
      await this.refreshInfo();
    }
  }

  setRemote(on: boolean): Promise<boolean> {
    return this.remoteCmd({ remote: on });
  }

  /** Asks for a one-time pairing code and waits until the decoration has received it from the relay. */
  async requestPair(timeoutMs = 15000, pollMs = 1000): Promise<string | null> {
    if (!(await this.remoteCmd({ pair: true }))) return null;
    const until = Date.now() + timeoutMs;
    for (;;) {
      const code = this.info?.perkuno?.remote?.code;
      if (code) return code;
      if (Date.now() >= until) return null;
      await new Promise((r) => setTimeout(r, pollMs));
      await this.refreshInfo();
    }
  }

  unlinkAll(): Promise<boolean> {
    return this.remoteCmd({ unlink: true });
  }

  close(): void {
    this.client?.close();
    this.client = null;
  }

  async send(patch: StatePatch, hold = false): Promise<void> {
    const c = this.client;
    if (!c || !this.state) return;
    this.state = applyPatch(this.state, patch);
    if (hold) this.holdUntil = Date.now() + 900;
    try {
      await c.send(patch);
      this.sendError = false;
    } catch (e) {
      console.warn('send failed', e);
      this.sendError = true;
    }
  }

  togglePower(): void {
    if (this.state) void this.send({ on: !this.state.on });
  }

  private briThrottled = throttle((v: number) => void this.send({ on: true, bri: v }, true), 120);
  setBrightness(v: number, final = false): void {
    this.briThrottled(v);
    if (final) this.briThrottled.flush();
  }

  private segThrottled = Object.fromEntries(
    SLIDER_KEYS.map((k) => [k, throttle((v: number) => void this.send({ seg: { [k]: v } }, true), 150)]),
  ) as Record<SliderKey, ReturnType<typeof throttle<[number]>>>;
  /** Effect slider: speed (sx), intensity (ix) or one of the effect's own sliders (c1–c3). */
  setSlider(key: SliderKey, v: number, final = false): void {
    this.segThrottled[key](v);
    if (final) this.segThrottled[key].flush();
  }

  applyScene(scene: SceneDef): void {
    const p = scenePatch(scene, this.effects, this.palettes);
    if (p) void this.send(p);
  }

  applyPreset(id: number): void {
    void this.send({ ps: id });
  }

  setEffect(fx: number): void {
    void this.send({ on: true, seg: { fx, fxdef: true } });
  }

  /** Applies a favourite/list key: p:<preset id> | s:<scene id> | e:<WLED effect name>. */
  applyKey(key: string): void {
    const id = key.slice(2);
    if (key.startsWith('p:')) this.applyPreset(Number(id));
    else if (key.startsWith('s:')) {
      const sc = SCENES.find((s) => s.id === id);
      if (sc) this.applyScene(sc);
    } else if (key.startsWith('e:')) {
      const fx = this.effects.indexOf(id);
      if (fx >= 0) this.setEffect(fx);
    }
  }

  setColor(rgb: RGB): void {
    const fx = this.seg?.fx ?? 0;
    void this.send(colorPatch(rgb, fx, parseFxData(this.fxdata[fx], fx), this.palettes));
  }

  /** Second/third effect colour; slot 0 goes through setColor so the colour really becomes visible. */
  setSlot(slot: number, rgb: RGB): void {
    if (slot === 0) return this.setColor(rgb);
    const col: RGB[] = [];
    col[slot] = rgb;
    void this.send({ seg: { col: Array.from(col, (c) => c ?? []) } });
  }

  private whiteThrottled = throttle((t: number) => this.setColor(whiteAt(t)), 150);
  setWhite(t: number, final = false): void {
    this.whiteThrottled(t);
    if (final) this.whiteThrottled.flush();
  }

  setPalette(pal: number): void {
    void this.send({ seg: { pal } });
  }

  setReverse(rev: boolean): void {
    void this.send({ seg: { rev } });
  }

  /** Smooth change between looks: WLED transition in 0.1 s units (7 = WLED default). */
  setSmooth(on: boolean): void {
    void this.send({ transition: on ? 7 : 0 });
  }

  /** Back to the scene's own values, or to the effect's defaults when no scene is active. */
  resetLook(): void {
    const sc = SCENES.find((s) => `s:${s.id}` === this.look);
    if (sc) return this.applyScene(sc);
    const fx = this.seg?.fx ?? 0;
    void this.send({ seg: { ...fxDefaults(this.fxdata[fx]), rev: false } });
  }

  setTimer(minutes: number): void {
    if (minutes > 0) {
      this.timerEnd = Date.now() + Math.min(255, minutes) * 60_000;
      void this.send({ nl: { on: true, dur: Math.min(255, minutes), mode: 0, tbri: 0 } });
    } else void this.send({ nl: { on: false } });
  }

  /** Saves the current look as a scene: a new one, or over the scene `over` (editing one of the owner's own). */
  async savePreset(name: string, over?: number): Promise<number> {
    const n = fitName(name);
    // Read the list right before choosing the place: another phone may have saved a scene meanwhile, or the list never
    // loaded – a stale list would put the new scene over someone's own one.
    if (!n || !(await this.loadPresets())) return -1;
    const id = over && over > 0 && over < 240 ? over : freePresetId(this.presets);
    if (id < 0) return -1;
    await this.send({ psave: id, n, ib: true, sb: true });
    for (let i = 0; i < 3; i++) {
      await sleep(600); // WLED writes presets.json asynchronously
      if ((await this.loadPresets(1)) && this.presets[String(id)]?.n === n) return id;
    }
    return -1;
  }

  /** What the scene editor puts back when the owner cancels. */
  snapshot(): Before | null {
    const s = this.state;
    const g = this.seg;
    if (!s || !g) return null;
    const keep = { fx: g.fx, pal: g.pal, sx: g.sx, ix: g.ix, c1: g.c1, c2: g.c2, c3: g.c3, rev: g.rev, col: $state.snapshot(g.col) };
    return { ps: s.ps > 0 && presetList(this.presets).some((p) => p.id === s.ps) ? s.ps : -1, look: { on: s.on, bri: s.bri, seg: keep } as StatePatch };
  }
  /** `gone`: a scene that no longer exists (just deleted), so only its look can come back. */
  restore(b: Before | null, gone?: number): void {
    if (!b) return;
    if (b.ps < 0 || b.ps === gone) return void this.send(b.look);
    void this.send({ ps: b.ps }); // the own scene itself, so it is marked active again (and a playlist goes on)
    void this.send({ on: b.look.on, bri: b.look.bri });
  }

  async deletePreset(id: number): Promise<void> {
    await this.send({ pdel: id });
    if (this.favs.includes(`p:${id}`)) await this.editFavs((l) => l.filter((k) => k !== `p:${id}`));
    await sleep(600);
    await this.loadPresets();
  }

  // ── Favourites: a small JSON file on the decoration, so every phone at home sees the same list ──

  /** The list on the decoration; the built-in one when there is no file yet; null when it could not be read. */
  private async readFavs(c: WledClient): Promise<string[] | null> {
    for (let i = 0; i < 3; i++) {
      if (i) await sleep(500);
      try {
        const f = await c.getJson<unknown>(FAV_FILE);
        return Array.isArray(f) ? f.filter((k): k is string => typeof k === 'string').slice(0, MAX_FAVS) : [...DEFAULT_FAVS];
      } catch (e) {
        if (String(e).includes('HTTP 404')) return [...DEFAULT_FAVS]; // new decoration or after a factory reset
        console.warn('favourites', e);
      }
    }
    return null;
  }

  async loadFavs(): Promise<void> {
    const c = this.client;
    if (!c) return;
    const f = await this.readFavs(c);
    if (f && this.client === c) this.favs = f;
  }

  private favQueue: Promise<void> = Promise.resolve();
  /**
   * Changes the list on the decoration, not this phone's copy of it: the change is applied to what is stored there now, so
   * another phone's favourites (or a list that failed to load) are never overwritten. The screen shows it at once.
   */
  private editFavs(change: (list: string[]) => string[]): Promise<void> {
    const c = this.client;
    if (!c) return Promise.resolve();
    this.favs = change(this.favs);
    this.favQueue = this.favQueue.then(async () => {
      try {
        const now = await this.readFavs(c);
        if (!now) throw new Error('favourites could not be read');
        const next = change(now).slice(0, MAX_FAVS);
        await c.upload(FAV_FILE, JSON.stringify(next));
        if (this.client !== c) return;
        this.favs = next;
        this.sendError = false;
      } catch (e) {
        console.warn('favourites not saved', e);
        if (this.client !== c) return;
        this.sendError = true;
        await this.loadFavs(); // show what is really stored
      }
    });
    return this.favQueue;
  }

  isFav(key: string): boolean {
    return this.favs.includes(key);
  }

  toggleFav(key: string): void {
    const add = !this.isFav(key);
    void this.editFavs((l) => (add ? [...l.filter((k) => k !== key), key] : l.filter((k) => k !== key)));
  }

  // ── Several decorations together (WLED UDP sync + direct commands to the other controllers) ──

  async loadPeers(): Promise<void> {
    const c = this.client;
    if (!c) return;
    let nodes: WledNode[] = [];
    try {
      nodes = await c.getNodes();
    } catch (e) {
      console.warn('nodes', e);
    }
    if (this.client !== c) return;
    this.nodes = nodes;
    const own = this.info?.ip;
    const peers = await Promise.all(
      nodes
        .filter((n) => n.ip && n.ip !== own)
        .map(async (n): Promise<Peer> => {
          const base = `http://${n.ip}`;
          const peer: Peer = { ip: n.ip, name: n.name || n.ip, base, ok: false, on: false, linked: false };
          try {
            const st = await new WledClient(base, { timeoutMs: 3000 }).getJson<WledState>('/json/state');
            peer.ok = true;
            peer.on = !!st.on;
            peer.linked = !!st.udpn && (st.udpn.rgrp & 1) === 1;
          } catch {
            // Listed by WLED but not answering right now: shown as unreachable.
          }
          return peer;
        }),
    );
    if (this.client === c) this.peers = peers;
  }

  private lookPatch(): StatePatch {
    const s = this.seg;
    const seg: SegPatch = s ? { fx: s.fx, sx: s.sx, ix: s.ix, pal: s.pal, col: s.col.map((c) => c.slice(0, 3)) } : {};
    return { on: !!this.state?.on, bri: this.state?.bri ?? 128, seg };
  }

  /** Sync settings go to the live state and to cfg.json, otherwise they are lost at the next power cut. */
  private async writeSync(base: string | null, send: boolean, receive: boolean, look?: StatePatch): Promise<void> {
    const c = base === null ? this.client : new WledClient(base, { timeoutMs: 4000 });
    if (!c) return;
    const rgrp = receive ? 1 : 0;
    const state: StatePatch = { ...(look ?? {}), udpn: { send, sgrp: 1, rgrp } };
    if (base === null) await this.send(state);
    else await c.postJson('/json/state', state);
    await c.postJson('/json/cfg', { if: { sync: { send: { en: send, dir: true, btn: true, grp: 1 }, recv: { grp: rgrp } } } });
  }

  /** One switch: every reachable decoration follows every other one (or none does). */
  async setTogether(on: boolean): Promise<void> {
    try {
      await this.writeSync(null, on, true);
      const look = on ? this.lookPatch() : undefined;
      await Promise.all(
        this.peers.filter((p) => p.ok && (on || p.linked)).map((p) => this.writeSync(p.base, on, on ? true : p.linked, look)),
      );
      this.sendError = false;
    } catch (e) {
      console.warn('sync not set', e);
      this.sendError = true;
    }
    await this.loadPeers();
  }

  async setPeerLinked(peer: Peer, linked: boolean): Promise<void> {
    try {
      await this.writeSync(peer.base, linked && this.syncOn, linked, linked && this.syncOn ? this.lookPatch() : undefined);
      this.sendError = false;
    } catch (e) {
      console.warn('peer sync not set', e);
      this.sendError = true;
    }
    await this.loadPeers();
  }

  async allOff(): Promise<void> {
    void this.send({ on: false });
    await Promise.all(
      this.peers
        .filter((p) => p.ok)
        .map((p) => new WledClient(p.base, { timeoutMs: 4000 }).postJson('/json/state', { on: false }).catch((e) => console.warn('off', p.ip, e))),
    );
    await this.loadPeers();
  }
}
