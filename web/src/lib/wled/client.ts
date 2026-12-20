import type { Presets, StatePatch, WledInfo, WledNode, WledSnapshot, WledState } from './types';

export type ConnStatus = 'connecting' | 'open' | 'closed';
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

export class WledClient {
  private ws: WsLike | null = null;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  constructor(
    readonly base: string,
    private opts: {
      fetch?: FetchLike;
      WebSocket?: WsCtor;
      timeoutMs?: number;
      location?: { protocol: string; host: string };
      /** Relay transport: where the socket lives, what to send first, and what to do when it is closed with a code. */
      wsUrl?: (loc: { protocol: string; host: string }) => string;
      wsHello?: () => string;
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

  /** One request; a locked decoration that says 401 gets one new sign-in and one more try. */
  private async req(path: string, init: RequestInit = {}): Promise<Response> {
    const r = await this.f(this.url(path), init);
    if (r.status === 401 && this.opts.onUnauthorized && (await this.opts.onUnauthorized())) return this.f(this.url(path), init);
    return r;
  }

  private get f(): FetchLike {
    return this.opts.fetch ?? ((i, init) => fetch(i, init));
  }

  async getJson<T>(path: string): Promise<T> {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), this.opts.timeoutMs ?? 6000);
    try {
      const r = await this.req(path, { signal: ctl.signal, cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status} ${path}`);
      return (await r.json()) as T;
    } finally {
      clearTimeout(t);
    }
  }

  getAll(): Promise<WledSnapshot> {
    return this.getJson<WledSnapshot>('/json');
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

  async postJson(path: string, body: unknown): Promise<void> {
    const r = await this.req(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status} ${path}`);
  }

  /** Writes a small file to the device filesystem (WLED POST /upload, the file name is the path). */
  async upload(name: string, text: string): Promise<void> {
    const fd = new FormData();
    fd.append('data', new Blob([text], { type: 'application/json' }), name);
    const r = await this.req('/upload', { method: 'POST', body: fd });
    if (!r.ok) throw new Error(`HTTP ${r.status} /upload`);
  }

  get wsOpen(): boolean {
    return !!this.ws && this.ws.readyState === 1;
  }

  /** WebSocket when open (low latency for sliders), otherwise HTTP POST /json/state. */
  async send(patch: StatePatch): Promise<void> {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(patch));
      return;
    }
    const r = await this.req('/json/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status} /json/state`);
  }

  connect(onMessage: (m: WsMessage) => void, onStatus: (s: ConnStatus) => void): void {
    const Ctor = this.opts.WebSocket ?? (globalThis.WebSocket as unknown as WsCtor | undefined);
    const loc = this.opts.location ?? globalThis.location;
    if (!Ctor || (!this.base && !loc)) {
      onStatus('closed');
      return;
    }
    this.stopped = false;
    const open = () => {
      if (this.stopped) return;
      onStatus('connecting');
      const q = this.opts.query?.();
      const ws = new Ctor(this.opts.wsUrl ? this.opts.wsUrl(loc) : wsUrl(this.base, loc) + (q ? '?' + q : ''));
      this.ws = ws;
      ws.onopen = () => {
        this.retry = 0;
        if (this.opts.wsHello) ws.send(this.opts.wsHello());
        onStatus('open');
      };
      ws.onmessage = (e) => {
        if (typeof e.data !== 'string') return; // binary frames = live LED preview, not used here
        let msg: WsMessage;
        try {
          msg = JSON.parse(e.data) as WsMessage;
        } catch {
          return; // WLED only sends JSON text frames; anything else is not for us
        }
        onMessage(msg);
      };
      ws.onclose = (ev) => {
        if (this.ws === ws) this.ws = null;
        if (this.stopped) return;
        this.opts.onWsClose?.(ev?.code ?? 0);
        if (this.stopped) return; // the handler closed this client (phone unlinked)
        onStatus('closed');
        const delay = Math.min(15000, 1000 * 2 ** this.retry++);
        this.timer = setTimeout(open, delay);
      };
      ws.onerror = () => ws.close();
    };
    open();
  }

  close(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.ws?.close();
    this.ws = null;
  }
}
