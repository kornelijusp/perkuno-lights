// Control from outside the home: the same page is served by the Perkuno relay (lights.perkuno.eu) and talks to the
// decoration through it. The phone holds one random token; which decoration it belongs to is known only to the relay.
import { WledClient } from './wled/client';
import type { WledNode } from './wled/types';

export const TOKEN_KEY = 'perkuno.remote.token';

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The relay marks the page it serves with <meta name="perkuno-remote">. */
export function isRemotePage(doc: Pick<Document, 'querySelector'> = document): boolean {
  return !!doc.querySelector('meta[name="perkuno-remote"]');
}

/** Pairing code from the link shown at home: https://…/#p=<code>. */
export function pairCodeFromHash(hash: string): string | null {
  const c = new URLSearchParams(hash.replace(/^#/, '')).get('p');
  return c && /^[\w-]{16,64}$/.test(c) ? c : null;
}

export function pairLink(link: string, code: string): string {
  return `${link}#p=${code}`;
}

export type ClaimResult = 'ok' | 'code' | 'full' | 'failed';

export class RemoteSession {
  /** Called when the relay no longer knows this phone (unlinked at home, factory reset). */
  onAuthLost: () => void = () => {};

  constructor(
    private store: Store | undefined = safeStorage(),
    private f: FetchLike = (i, init) => fetch(i, init),
    /**
     * The app is not served by the relay: it names the relay. With `account` the phone uses the signed-in account
     * and names the decoration; the relay lets it through only if that decoration is linked to the account.
     */
    private at: { origin: string; key: string; account?: { token: () => string | null; device: string } } = { origin: '', key: TOKEN_KEY },
  ) {
    this._token = at.account ? null : (store?.getItem(at.key) ?? null);
  }

  private _token: string | null;
  get token(): string | null {
    return this.at.account ? this.at.account.token() : this._token;
  }
  set token(v: string | null) {
    this._token = v;
  }
  /** The decoration this session names (account mode only). */
  get device(): string | undefined {
    return this.at.account?.device;
  }

  get origin(): string {
    return this.at.origin;
  }

  /** Exchanges the one-time code for this phone's token. */
  async claim(code: string, label = ''): Promise<ClaimResult> {
    try {
      const r = await this.f(this.at.origin + '/api/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, label }) });
      if (r.status === 403) return 'code';
      if (r.status === 409) return 'full';
      if (!r.ok) return 'failed';
      const body = (await r.json()) as { token?: string };
      if (!body.token) return 'failed';
      this.token = body.token;
      this.store?.setItem(this.at.key, body.token);
      return 'ok';
    } catch {
      return 'failed';
    }
  }

  forget(): void {
    this.token = null;
    this.store?.removeItem(this.at.key);
  }

  /** Removes this phone's access on the relay, then locally. */
  async unlinkThisPhone(): Promise<void> {
    try {
      await this.fetch('/api/token', { method: 'DELETE' });
    } catch {
      // Without a connection the token is still removed from this phone.
    }
    this.forget();
  }

  /** fetch that adds the token to relay calls only – never to other hosts (firmware download from GitHub). */
  fetch: FetchLike = async (input, init = {}) => {
    if (!input.startsWith('/api/')) return this.f(input, init);
    if (!this.token) return this.f(this.at.origin + input, init);
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${this.token}`);
    if (this.device) headers.set('X-Device', this.device);
    const r = await this.f(this.at.origin + input, { ...init, headers });
    if (r.status === 401) this.onAuthLost();
    return r;
  };
}

function safeStorage(): Store | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined; // blocked in private mode
  }
}

/** WLED client that goes through the relay. */
export class RemoteClient extends WledClient {
  constructor(private session: RemoteSession, opts: ConstructorParameters<typeof WledClient>[1] = {}) {
    super('/api/d', {
      ...opts,
      fetch: session.fetch,
      wsUrl: (loc) => (session.origin ? session.origin.replace(/^http/i, 'ws') : `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}`) + '/api/ws',
      wsHello: () => JSON.stringify(session.device ? { token: session.token, device: session.device } : { token: session.token }),
      onWsClose: (code) => code === 4401 && session.onAuthLost(),
    });
  }

  /** The relay has no raw file upload; favourites are a JSON document posted to their path. */
  override async upload(name: string, text: string): Promise<void> {
    await this.postJson(name.startsWith('/') ? name : `/${name}`, JSON.parse(text));
  }

  /** Other decorations at home are not reachable from outside. */
  override async getNodes(): Promise<WledNode[]> {
    return [];
  }
}

/** Sends the firmware through the relay, which checks it against the given SHA-256 before the decoration does. */
export function remoteUpload(session: RemoteSession) {
  return (bytes: Uint8Array, sha256: string): Promise<Response> =>
    session.fetch('/api/d/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'x-sha256': sha256 },
      body: bytes as BodyInit,
    });
}
