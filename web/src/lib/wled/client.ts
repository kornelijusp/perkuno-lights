import type { Presets, StatePatch, WledInfo, WledNode, WledSnapshot, WledState } from './types';

/** `lost`: neither the socket nor a plain request gets through any more. */
export type ConnStatus = 'connecting' | 'open' | 'closed' | 'lost';
export interface WsMessage {
  state?: WledState;
  info?: WledInfo;
  error?: number;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
type WsLike = {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onclose: ((ev: { code?: number }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
};
type WsCtor = new (url: string) => WsLike;

/** '' = same origin (UI served by the device). Accepts "192.168.1.5", "host:8080" or a full URL. */
export function normalizeBase(host: string): string {
  const h = host.trim().replace(/\/+$/, '');
  if (!h) return '';
  return /^https?:\/\//i.test(h) ? h : `http://${h}`;
}

export function wsUrl(base: string, loc: { protocol: string; host: string }): string {
  if (!base) return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/ws`;
  return base.replace(/^http/i, 'ws') + '/ws';
}

/** WLED answer to a command that came while its JSON buffer was in use: the command was dropped (ws.cpp ERR_NOBUF). */
const ERR_BUSY = 3;

export class WledClient {
  private ws: WsLike | null = null;
  /** The socket is open and (relay) the sign-in message has gone out: commands may be sent. */
  private live = false;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private events: { message: (m: WsMessage) => void; status: (s: ConnStatus) => void } | null = null;
  /** Commands sent over the socket since the last sign of life from the other side. */
  private unacked: StatePatch[] = [];
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private busyTries = 0;
  private lastRx = 0;

  constructor(
    readonly base: string,
    private opts: {
      fetch?: FetchLike;
      WebSocket?: WsCtor;
      timeoutMs?: number;
      /** How long a command may stay without any answer before the socket is taken for dead. */
      ackMs?: number;
      location?: { protocol: string; host: string };
      /** Relay transport: where the socket lives, what to send first, and what to do when it is closed with a code. */
      wsUrl?: (loc: { protocol: string; host: string }) => string;
      wsHello?: () => string | Promise<string>;
      onWsClose?: (code: number) => void;
      /** A locked decoration at home: the session parameter added to every address ("ps=…"). */
      query?: () => string;
      /** A 401 from a locked decoration: sign in again (new session or key); true = try once more. */
      onUnauthorized?: () => Promise<boolean>;
    } = {},
  ) {}

  /** Address of `path` on the decoration, with the session of a locked decoration. */
  url(path: string): string {
    const q = this.opts.query?.();
    return this.base + path + (q ? (path.includes('?') ? '&' : '?') + q : '');
  }

  private get f(): FetchLike {
    return this.opts.fetch ?? ((i, init) => fetch(i, init));
  }

  /**
   * One request with a time limit (a phone that left the Wi-Fi would otherwise wait for an answer for minutes).
   * A locked decoration that says 401 gets one new sign-in and one more try.
   */
  private async req<T>(path: string, init: RequestInit, read: (r: Response) => Promise<T>, ms: number): Promise<T> {
    const once = async (): Promise<{ status: number; body: T } | { status: number; body?: undefined }> => {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), ms);
      try {
        const r = await this.f(this.url(path), { ...init, signal: ctl.signal });
        return r.ok ? { status: r.status, body: await read(r) } : { status: r.status };
      } finally {
        clearTimeout(t);
      }
    };
    let r = await once();
    if (r.status === 401 && this.opts.onUnauthorized && (await this.opts.onUnauthorized())) r = await once();
    if (r.status < 200 || r.status > 299) throw new Error(`HTTP ${r.status} ${path}`);
    return r.body as T;
  }

  getJson<T>(path: string): Promise<T> {
    return this.req(path, { cache: 'no-store' }, (r) => r.json() as Promise<T>, this.opts.timeoutMs ?? 6000);
  }

  getAll(): Promise<WledSnapshot> {
    return this.getJson<WledSnapshot>('/json');
  }
  /** State and info only: the lists of effects and palettes are already known. */
  getStateInfo(): Promise<Pick<WledSnapshot, 'state' | 'info'>> {
    return this.getJson('/json/si');
  }
  getFxData(): Promise<string[]> {
    return this.getJson<string[]>('/json/fxdata');
  }
  getPresets(): Promise<Presets> {
    return this.getJson<Presets>('/presets.json');
  }
  async getNodes(): Promise<WledNode[]> {
    const r = await this.getJson<{ nodes?: WledNode[] }>('/json/nodes');
    return r.nodes ?? [];
  }

  /** The relay itself waits up to 8 s for the decoration, so a write is given a little longer than that. */
  postJson(path: string, body: unknown, ms = this.opts.timeoutMs ?? 9000): Promise<void> {
    return this.req(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, async () => {}, ms);
  }

  /** Writes a small file to the device filesystem (WLED POST /upload, the file name is the path). */
  upload(name: string, text: string): Promise<void> {
    const fd = new FormData();
    fd.append('data', new Blob([text], { type: 'application/json' }), name);
    return this.req('/upload', { method: 'POST', body: fd }, async () => {}, this.opts.timeoutMs ?? 9000);
  }

  get wsOpen(): boolean {
    return this.live && !!this.ws && this.ws.readyState === 1;
  }

  /** WebSocket when open (low latency for sliders), otherwise HTTP POST /json/state. */
  async send(patch: StatePatch): Promise<void> {
    if (!this.wsOpen) return this.postJson('/json/state', patch);
    this.ws!.send(JSON.stringify(patch));
    this.unacked.push(patch);
    if (this.unacked.length > 30) this.unacked.shift();
    this.watchdog ??= setTimeout(() => void this.silent(), this.opts.ackMs ?? 2500);
  }

  /**
   * Nothing came back after a command. The socket may be dead although it still says "open" (the phone changed network):
   * the commands go out again as plain requests (they carry absolute values, repeating is harmless) and a new socket is opened.
   */
  private async silent(): Promise<void> {
    this.watchdog = null;
    const again = this.unacked;
    this.unacked = [];
    if (this.stopped || !again.length) return;
    let ok = true;
    try {
      for (const p of again) await this.postJson('/json/state', p, 4000);
    } catch {
      ok = false;
    }
    if (this.stopped) return;
    if (!ok) this.events?.status('lost');
    if (!this.stopped) this.openSocket();
  }

  /** The decoration was busy and dropped the last command: send it again shortly. */
  private busy(): void {
    const again = this.unacked;
    this.settle();
    if (!again.length || ++this.busyTries > 4) return;
    setTimeout(() => {
      // a newer command of the same kind may be on its way already: keep the order, oldest first
      const newer = this.unacked;
      this.unacked = [];
      if (!this.stopped) for (const p of [...again, ...newer]) void this.send(p).catch((e) => console.warn('resend', e));
    }, 150 * this.busyTries);
  }

  private settle(): void {
    this.unacked = [];
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = null;
  }

  connect(onMessage: (m: WsMessage) => void, onStatus: (s: ConnStatus) => void): void {
    this.events = { message: onMessage, status: onStatus };
    this.stopped = false;
    this.openSocket();
  }

  /** The page came back to the front: phones silently cut sockets in the background, so do not wait for the next try. */
  wake(): void {
    if (this.stopped || !this.events) return;
    const opening = !!this.ws && !this.live;
    if (opening || (this.wsOpen && Date.now() - this.lastRx < 10_000)) return;
    this.retry = 0;
    this.openSocket();
  }

  private openSocket(): void {
    const Ctor = this.opts.WebSocket ?? (globalThis.WebSocket as unknown as WsCtor | undefined);
    const loc = this.opts.location ?? globalThis.location;
    const ev = this.events;
    if (!ev || this.stopped) return;
    if (!Ctor || (!this.base && !loc)) return ev.status('closed');
    this.dropSocket();
    ev.status('connecting');
    const q = this.opts.query?.();
    const ws = new Ctor(this.opts.wsUrl ? this.opts.wsUrl(loc) : wsUrl(this.base, loc) + (q ? '?' + q : ''));
    this.ws = ws;
    let over = false;
    const closed = (code: number) => {
      if (over || this.ws !== ws) return;
      over = true;
      clearTimeout(limit);
      this.dropSocket();
      if (this.stopped) return;
      this.opts.onWsClose?.(code);
      if (this.stopped) return; // the handler closed this client (phone unlinked)
      ev.status('closed');
      if (this.stopped) return;
      this.timer = setTimeout(() => this.openSocket(), Math.min(15000, 1000 * 2 ** this.retry++));
    };
    // on a network that swallows everything a socket neither opens nor fails
    const limit = setTimeout(() => closed(0), 8000);
    const ready = () => {
      if (this.ws !== ws || over) return;
      clearTimeout(limit);
      this.live = true;
      this.retry = 0;
      this.lastRx = Date.now();
      ev.status('open');
    };
    ws.onopen = () => {
      const hello = this.opts.wsHello?.();
      const say = (h: string) => {
        if (this.ws !== ws || over) return;
        ws.send(h);
        ready();
      };
      if (hello === undefined) ready();
      else if (typeof hello === 'string') say(hello);
      else hello.then(say, () => closed(0));
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return; // binary frames = live LED preview, not used here
      let msg: WsMessage;
      try {
        msg = JSON.parse(e.data) as WsMessage;
      } catch {
        return; // WLED only sends JSON text frames; anything else is not for us
      }
      this.lastRx = Date.now();
      if (msg.error === ERR_BUSY) return this.busy();
      this.busyTries = 0;
      this.settle();
      ev.message(msg);
    };
    ws.onclose = (e) => closed(e?.code ?? 0);
    ws.onerror = () => ws.close(); // the close event that follows carries the code
  }

  /** Lets go of the current socket without waiting for its goodbye (a dead one may take a minute to say it). */
  private dropSocket(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const ws = this.ws;
    this.ws = null;
    this.live = false;
    if (!ws) return;
    ws.onopen = ws.onclose = ws.onerror = ws.onmessage = null;
    try {
      ws.close();
    } catch {
      /* already closed */
    }
  }

  close(): void {
    this.stopped = true;
    this.settle();
    this.dropSocket();
  }
}
