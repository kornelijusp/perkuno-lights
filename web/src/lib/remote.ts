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
  token: string | null;
  /** Called when the relay no longer knows this phone (unlinked at home, factory reset). */
  onAuthLost: () => void = () => {};

  constructor(
    private store: Store | undefined = safeStorage(),
    private f: FetchLike = (i, init) => fetch(i, init),
  ) {
    this.token = store?.getItem(TOKEN_KEY) ?? null;
  }

  /** Exchanges the one-time code for this phone's token. */
  async claim(code: string, label = ''): Promise<ClaimResult> {
    try {
      const r = await this.f('/api/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, label }) });
      if (r.status === 403) return 'code';
      if (r.status === 409) return 'full';
      if (!r.ok) return 'failed';
      const body = (await r.json()) as { token?: string };
      if (!body.token) return 'failed';
      this.token = body.token;
      this.store?.setItem(TOKEN_KEY, body.token);
      return 'ok';
    } catch {
      return 'failed';
    }
  }

  forget(): void {
    this.token = null;
    this.store?.removeItem(TOKEN_KEY);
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
    if (!input.startsWith('/api/') || !this.token) return this.f(input, init);
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${this.token}`);
    const r = await this.f(input, { ...init, headers });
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
      wsUrl: (loc) => `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/api/ws`,
      wsHello: () => JSON.stringify({ token: session.token }),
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
