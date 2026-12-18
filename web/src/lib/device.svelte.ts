import { WledClient, type ConnStatus, type WsMessage } from './wled/client';
import { applyPatch, mainSegIndex } from './wled/patch';
import type { Presets, RGB, StatePatch, WledInfo, WledNode, WledState } from './wled/types';
import { colorPatch, freePresetId, parseFxData, scenePatch, type SceneDef } from './catalog';
import { throttle } from './throttle';

export type Status = 'loading' | 'ready' | 'offline';

/** Live model of one WLED device. All writes are optimistic; the WebSocket echo reconciles. */
export class Device {
  status = $state<Status>('loading');
  conn = $state<ConnStatus>('closed');
  state = $state<WledState | null>(null);
  info = $state<WledInfo | null>(null);
  effects = $state<string[]>([]);
  palettes = $state<string[]>([]);
  fxdata = $state<string[]>([]);
  presets = $state<Presets>({});
  nodes = $state<WledNode[]>([]);
  sendError = $state(false);
  base = $state('');

  private client: WledClient | null = null;
  private holdUntil = 0;

  readonly hasSound = $derived(!!(this.state?.AudioReactive || this.info?.u?.AudioReactive));
  readonly seg = $derived(this.state ? this.state.seg[mainSegIndex(this.state)] : undefined);
  readonly name = $derived(this.info?.name?.trim() || 'WLED');

  async open(base: string): Promise<void> {
    this.client?.close();
    const c = new WledClient(base);
    this.client = c;
    this.base = base;
    this.status = 'loading';
    this.state = null;
    this.presets = {};
    this.nodes = [];
    try {
      const all = await c.getAll();
      if (this.client !== c) return;
      this.state = all.state;
      this.info = all.info;
      this.effects = all.effects ?? [];
      this.palettes = all.palettes ?? [];
      this.status = 'ready';
    } catch (e) {
      if (this.client !== c) return;
      console.warn('WLED unreachable', base || location.host, e);
      this.status = 'offline';
      return;
    }
    c.connect(
      (m) => this.onMessage(c, m),
      (s) => this.onConn(c, s),
    );
    c.getFxData()
      .then((d) => this.client === c && (this.fxdata = d))
      .catch((e) => console.warn('fxdata', e));
    this.loadPresets();
    this.loadNodes();
  }

  private onMessage(c: WledClient, m: WsMessage): void {
    if (this.client !== c) return;
    if (m.info) this.info = m.info;
    if (m.state) {
      // While a slider is moving, keep the local value so the thumb does not jump back.
      if (this.state && Date.now() < this.holdUntil) {
        const local = this.state;
        const segs = m.state.seg.map((s) => {
          const l = local.seg.find((x) => x.id === s.id);
          return l ? { ...s, sx: l.sx } : s;
        });
        this.state = { ...m.state, bri: local.bri, on: local.on, seg: segs };
      } else {
        this.state = m.state;
      }
      if (this.status !== 'ready') this.status = 'ready';
    }
  }

  private onConn(c: WledClient, s: ConnStatus): void {
    if (this.client !== c) return;
    this.conn = s;
    if (s === 'closed') {
      c.getJson<WledState>('/json/state')
        .then((st) => this.client === c && ((this.state = st), (this.status = 'ready')))
        .catch(() => this.client === c && (this.status = 'offline'));
    }
  }

  async loadPresets(): Promise<void> {
    const c = this.client;
    if (!c) return;
    try {
      const p = await c.getPresets();
      if (this.client === c) this.presets = p;
    } catch (e) {
      console.warn('presets', e); // a fresh device has no presets.json yet
    }
  }

  async loadNodes(): Promise<void> {
    const c = this.client;
    if (!c) return;
    try {
      const n = await c.getNodes();
      if (this.client === c) this.nodes = n;
    } catch (e) {
      console.warn('nodes', e);
    }
  }

  retry(): void {
    void this.open(this.base);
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

  private sxThrottled = throttle((v: number) => void this.send({ seg: { sx: v } }, true), 150);
  setSpeed(v: number, final = false): void {
    this.sxThrottled(v);
    if (final) this.sxThrottled.flush();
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

  setColor(rgb: RGB): void {
    const fx = this.seg?.fx ?? 0;
    void this.send(colorPatch(rgb, fx, parseFxData(this.fxdata[fx], fx), this.palettes));
  }

  setTimer(minutes: number): void {
    if (minutes > 0) void this.send({ nl: { on: true, dur: Math.min(255, minutes), mode: 0, tbri: 0 } });
    else void this.send({ nl: { on: false } });
  }

  async savePreset(name: string): Promise<boolean> {
    const id = freePresetId(this.presets);
    if (id < 0 || !name.trim()) return false;
    await this.send({ psave: id, n: name.trim().slice(0, 32), ib: true, sb: true });
    await new Promise((r) => setTimeout(r, 600)); // WLED writes presets.json asynchronously
    await this.loadPresets();
    return !!this.presets[String(id)]?.n;
  }

  async deletePreset(id: number): Promise<void> {
    await this.send({ pdel: id });
    await new Promise((r) => setTimeout(r, 600));
    await this.loadPresets();
  }
}
