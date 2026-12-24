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

/** The signed-in account behind a session: always gives a token that still works, renewing it first if needed. */
export interface AccountAccess {
  token: () => string | null;
  ready?: () => Promise<string | null>;
  renew?: () => Promise<boolean>;
  /** False once the account was signed out (not merely offline). */
  signedIn?: () => boolean;
  /** Takes the decoration off the account (the relay hands ownership over and changes the lock key). */
  unlink?: (device: string) => Promise<boolean>;
  device: string;
}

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
    private at: { origin: string; key: string; account?: AccountAccess } = { origin: '', key: TOKEN_KEY },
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

  /** Removes this phone's (or, signed in, this account's) access on the relay, then locally. False = not done. */
  async unlinkThisPhone(): Promise<boolean> {
    const acc = this.at.account;
    if (acc?.unlink) return acc.unlink(acc.device);
    try {
      await this.fetch('/api/token', { method: 'DELETE' });
    } catch {
      // Without a connection the token is still removed from this phone.
    }
    this.forget();
    return true;
  }

  /** fetch that adds the token to relay calls only – never to other hosts (firmware download from GitHub). */
  fetch: FetchLike = async (input, init = {}) => {
    if (!input.startsWith('/api/')) return this.f(input, init);
    const tok = await this.fresh();
    if (!tok) {
      if (!this.at.account) return this.f(this.at.origin + input, init);
      if (this.at.account.signedIn?.() === false) this.onAuthLost();
      throw new Error('no account token'); // offline while the token ran out: not a reason to forget the decoration
    }
    const call = (t: string) => {
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${t}`);
      if (this.device) headers.set('X-Device', this.device);
      return this.f(this.at.origin + input, { ...init, headers });
    };
    let r = await call(tok);
    // an account token may be refused only because it is old; the decoration is lost if a new one is refused too
    if (r.status === 401 && (await this.at.account?.renew?.())) r = await call(this.token ?? tok);
    if (r.status === 401) this.onAuthLost();
    return r;
  };

  /** A token that works now (the phone may have slept for hours since the last one was given). */
  private async fresh(): Promise<string | null> {
    return this.at.account?.ready ? this.at.account.ready() : this.token;
  }

  /** First message on the relay socket. */
  hello(): string | Promise<string> {
    const say = (token: string | null) => {
      if (!token) throw new Error('no account token');
      return JSON.stringify(this.device ? { token, device: this.device } : { token });
    };
    return this.at.account?.ready ? this.at.account.ready().then(say) : JSON.stringify(this.device ? { token: this.token, device: this.device } : { token: this.token });
  }

  /** The relay refused the socket's token. With an account the next request finds out why (renews, or reports the loss). */
  refused(): void {
    if (!this.at.account?.renew) this.onAuthLost();
  }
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
      wsHello: () => session.hello(),
      onWsClose: (code) => code === 4401 && session.refused(),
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
