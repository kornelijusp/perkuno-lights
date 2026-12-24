// Perkuno Lights account (needed only for control away from home). The sign-in service sits behind the relay at
// /auth/v1 and keeps its own user list. The session is stored on the phone; the access token is renewed before it runs out.
import { sha256Hex } from './update';

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const KEY = 'perkuno.app.session';
/** Longest wait for the relay; without it a dead connection would hold the whole app up. */
const CALL_MS = 12_000;
export const APP_REDIRECT = 'eu.perkuno.lights://login';

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function rnd(n: number): string {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b64url(b).slice(0, n);
}

interface Bridge {
  isNativePlatform?: () => boolean;
  nativePromise?: (plugin: string, method: string, options: unknown) => Promise<unknown>;
}
/** The shell's system sign-in sheet, or null outside the app. Resolves with the address it came back to, null if closed. */
export function systemSignIn(w: unknown = globalThis): ((url: string) => Promise<string | null>) | null {
  const cap = (w as { Capacitor?: Bridge } | null)?.Capacitor;
  if (!cap?.isNativePlatform?.() || typeof cap.nativePromise !== 'function') return null;
  return async (url) => {
    try {
      const r = (await cap.nativePromise!('AuthSession', 'start', { url, scheme: 'eu.perkuno.lights' })) as { url?: unknown } | null;
      return typeof r?.url === 'string' ? r.url : null;
    } catch (e) {
      if (String((e as { code?: string; message?: string })?.code ?? (e as Error)?.message).includes('cancelled')) return null;
      throw e;
    }
  };
}

export interface Session {
  access: string;
  refresh: string;
  /** ms since epoch */
  expires: number;
  email: string;
}
export interface Linked {
  id: string;
  name: string;
  fw: string;
  online: boolean;
  /** MAC of the decoration: recognises it at home even on a phone that never saw it there. */
  mac?: string;
  role?: 'owner' | 'member';
  /** "Only my account" is on; `key` signs this phone in at home. */
  locked?: boolean;
  key?: string;
}
export interface Members {
  members: { id: string; email: string; role: 'owner' | 'member'; me: boolean }[];
  invites: string[];
  locked: boolean;
}
export type AuthError = 'credentials' | 'unconfirmed' | 'exists' | 'weak' | 'code' | 'limit' | 'network' | 'failed';
export type Providers = { google: boolean; apple: boolean };

type Body = { error_code?: string; error?: string; msg?: string } | null;

function errorOf(status: number, body: Body): AuthError {
  const c = body?.error_code ?? body?.error ?? '';
  if (status === 429 || c === 'over_request_rate_limit' || c === 'over_email_send_rate_limit') return 'limit';
  if (c === 'invalid_credentials' || c === 'invalid_grant') return 'credentials';
  if (c === 'email_not_confirmed') return 'unconfirmed';
  if (c === 'user_already_exists' || c === 'email_exists') return 'exists';
  if (c === 'weak_password') return 'weak';
  if (c === 'otp_expired') return 'code';
  return 'failed';
}

export class Account {
  session: Session | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Called when the session changes (sign in, sign out, renewed or lost). */
  onChange: (s: Session | null) => void = () => {};

  constructor(
    private origin: string,
    private store: Store,
    private f: FetchLike = (i, init) => fetch(i, init),
    private now: () => number = () => Date.now(),
  ) {
    try {
      const s = JSON.parse(store.getItem(KEY) ?? 'null') as Session | null;
      if (s && typeof s.access === 'string' && typeof s.refresh === 'string' && typeof s.expires === 'number') this.session = s;
    } catch {
      /* broken storage → signed out */
    }
  }

  get email(): string | null {
    return this.session?.email ?? null;
  }

  /** The access token if it is still valid for at least a minute. */
  token = (): string | null => (this.session && this.session.expires - this.now() > 60_000 ? this.session.access : null);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async call(path: string, init: RequestInit & { json?: unknown } = {}): Promise<{ status: number; body: any }> {
    const headers = new Headers(init.headers);
    let body = init.body;
    if (init.json !== undefined) {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(init.json);
    }
    const { json: _json, ...rest } = init;
    void _json;
    const ctl = new AbortController();
    const limit = setTimeout(() => ctl.abort(), CALL_MS);
    try {
      const r = await this.f(this.origin + path, { ...rest, headers, body, signal: ctl.signal });
      let b: unknown = null;
      try {
        b = await r.json();
      } catch {
        /* empty body */
      }
      return { status: r.status, body: b };
    } catch {
      return { status: 0, body: null };
    } finally {
      clearTimeout(limit);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private save(b: any): boolean {
    if (!b || typeof b.access_token !== 'string' || typeof b.refresh_token !== 'string') return false;
    this.session = {
      access: b.access_token,
      refresh: b.refresh_token,
      expires: this.now() + (Number(b.expires_in) || 3600) * 1000,
      email: String(b.user?.email ?? this.session?.email ?? ''),
    };
    this.store.setItem(KEY, JSON.stringify(this.session));
    this.schedule();
    this.onChange(this.session);
    return true;
  }

  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.session) return;
    const wait = Math.max(5_000, this.session.expires - this.now() - 5 * 60_000);
    this.timer = setTimeout(() => void this.renew(), wait);
  }

  /** Makes sure a valid token is there (call on start and when the app comes back). */
  async ready(): Promise<string | null> {
    if (!this.session) return null;
    if (this.session.expires - this.now() > 5 * 60_000) {
      this.schedule();
      return this.session.access;
    }
    return (await this.renew()) ? (this.session?.access ?? null) : this.token();
  }

  private renewing: Promise<boolean> | null = null;
  /** One renewal at a time: a refresh token works once, a second call with the same one could sign the owner out. */
  renew(): Promise<boolean> {
    return (this.renewing ??= this.renewOnce().finally(() => (this.renewing = null)));
  }
  private async renewOnce(): Promise<boolean> {
    const was = this.session;
    if (!was) return false;
    const r = await this.call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', json: { refresh_token: was.refresh } });
    if (this.session !== was) return !!this.session; // signed out or in again meanwhile
    if (this.save(r.body)) return true;
    if (r.status === 400 || r.status === 401 || r.status === 403) {
      this.drop(); // refresh token revoked or account deleted
      return false;
    }
    // offline, too many requests or the service is down: keep the session, try again soon
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.renew(), 30_000);
    return false;
  }

  async signIn(email: string, password: string): Promise<AuthError | null> {
    const r = await this.call('/auth/v1/token?grant_type=password', { method: 'POST', json: { email: email.trim(), password } });
    if (r.status === 0) return 'network';
    return this.save(r.body) ? null : errorOf(r.status, r.body);
  }

  /** Creates the account; a code is sent by e-mail and must be entered with confirm(). */
  async signUp(email: string, password: string): Promise<AuthError | null> {
    const r = await this.call('/auth/v1/signup', { method: 'POST', json: { email: email.trim(), password } });
    if (r.status === 0) return 'network';
    if (r.status >= 400) return errorOf(r.status, r.body);
    // An already confirmed e-mail comes back as a user without identities (no mail is sent).
    if (Array.isArray(r.body?.identities) && r.body.identities.length === 0) return 'exists';
    return null;
  }

  /** The 8-digit code from the e-mail: confirms a new account ('signup') or allows a new password ('recovery'). */
  async confirm(email: string, code: string, type: 'signup' | 'recovery'): Promise<AuthError | null> {
    const r = await this.call('/auth/v1/verify', { method: 'POST', json: { type, email: email.trim(), token: code.replace(/\s/g, '') } });
    if (r.status === 0) return 'network';
    return this.save(r.body) ? null : r.status === 429 ? 'limit' : 'code';
  }

  async resend(email: string): Promise<AuthError | null> {
    const r = await this.call('/auth/v1/resend', { method: 'POST', json: { type: 'signup', email: email.trim() } });
    return r.status === 0 ? 'network' : r.status >= 400 ? errorOf(r.status, r.body) : null;
  }

  /** Sends a code for a new password. Says nothing about whether the e-mail has an account. */
  async forgot(email: string): Promise<AuthError | null> {
    const r = await this.call('/auth/v1/recover', { method: 'POST', json: { email: email.trim() } });
    return r.status === 0 ? 'network' : r.status === 429 ? 'limit' : null;
  }

  async setPassword(password: string): Promise<AuthError | null> {
    const t = await this.ready();
    if (!t) return 'failed';
    const r = await this.call('/auth/v1/user', { method: 'PUT', headers: { Authorization: 'Bearer ' + t }, json: { password } });
    if (r.status === 0) return 'network';
    return r.status < 400 ? null : errorOf(r.status, r.body);
  }

  /**
   * Sign-in with Apple or Google: the shell opens the system's sign-in sheet (ASWebAuthenticationSession) at the
   * sign-in service, which comes back to eu.perkuno.lights://login?code=…; the code is exchanged with the PKCE verifier.
   */
  async oauth(provider: 'apple' | 'google', open: (url: string) => Promise<string | null>): Promise<AuthError | null> {
    const verifier = rnd(48);
    // plain JS: crypto.subtle is missing where the web view does not count the app's own address as secure
    const challenge = b64url(Uint8Array.from(sha256Hex(new TextEncoder().encode(verifier)).match(/../g)!, (h) => parseInt(h, 16)));
    const q = new URLSearchParams({ provider, redirect_to: APP_REDIRECT, code_challenge: challenge, code_challenge_method: 's256' });
    let back: string | null;
    try {
      back = await open(`${this.origin}/auth/v1/authorize?${q}`);
    } catch {
      return 'failed';
    }
    if (!back) return null; // closed by the owner: not an error
    const code = new URL(back.replace(/^eu\.perkuno\.lights:\/\//, 'https://app/')).searchParams.get('code');
    if (!code) return 'failed';
    const r = await this.call('/auth/v1/token?grant_type=pkce', { method: 'POST', json: { auth_code: code, code_verifier: verifier } });
    if (r.status === 0) return 'network';
    return this.save(r.body) ? null : errorOf(r.status, r.body);
  }

  async providers(): Promise<Providers> {
    const r = await this.call('/auth/v1/settings');
    return { google: r.body?.external?.google === true, apple: r.body?.external?.apple === true };
  }

  async signOut(): Promise<void> {
    const t = this.token();
    if (t) await this.call('/auth/v1/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + t } });
    this.drop();
  }

  /** Deletes the account and its links to decorations (App Store rule: deletable inside the app). */
  async deleteAccount(): Promise<boolean> {
    const t = await this.ready();
    if (!t) return false;
    const r = await this.call('/api/account', { method: 'DELETE', headers: { Authorization: 'Bearer ' + t } });
    if (r.status !== 200) return false;
    this.drop();
    return true;
  }

  drop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.session = null;
    this.store.removeItem(KEY);
    this.onChange(null);
  }

  // ── decorations of the account (relay) ──
  async devices(): Promise<Linked[] | null> {
    const t = await this.ready();
    if (!t) return null;
    const ask = (tok: string) => this.call('/api/account/devices', { headers: { Authorization: 'Bearer ' + tok } });
    let r = await ask(t);
    if (r.status === 401 && (await this.renew()) && this.session) r = await ask(this.session.access);
    if (r.status === 401) {
      this.drop();
      return null;
    }
    return r.status === 200 && Array.isArray(r.body?.devices) ? (r.body.devices as Linked[]) : null;
  }

  /** Links the decoration whose one-time code was just read at home. Returns its relay id. */
  async link(code: string): Promise<{ id: string; name: string } | null> {
    const t = await this.ready();
    if (!t) return null;
    const r = await this.call('/api/account/claim', { method: 'POST', headers: { Authorization: 'Bearer ' + t }, json: { code } });
    return r.status === 200 && typeof r.body?.device === 'string' ? { id: r.body.device, name: String(r.body.name ?? '') } : null;
  }

  private async authed(path: string, init: RequestInit & { json?: unknown } = {}) {
    const t = await this.ready();
    if (!t) return { status: 401, body: null };
    return this.call(path, { ...init, headers: { ...(init.headers ?? {}), Authorization: 'Bearer ' + t } });
  }
  private dev = (id: string) => '/api/account/devices/' + encodeURIComponent(id);

  // ── sharing (the owner and the members of one decoration) ──
  async members(id: string): Promise<Members | null> {
    const r = await this.authed(this.dev(id) + '/members');
    return r.status === 200 && Array.isArray(r.body?.members) ? (r.body as Members) : null;
  }
  /** 'ok' | 'email' (not an address) | 'already' (shared already) | 'full' | 'failed' */
  async invite(id: string, email: string): Promise<'ok' | 'email' | 'already' | 'full' | 'failed'> {
    const r = await this.authed(this.dev(id) + '/invite', { method: 'POST', json: { email } });
    if (r.status === 200) return 'ok';
    if (r.status === 400) return 'email';
    if (r.status === 409) return r.body?.error === 'already' ? 'already' : 'full';
    return 'failed';
  }
  async cancelInvite(id: string, email: string): Promise<boolean> {
    return (await this.authed(this.dev(id) + '/invites/' + encodeURIComponent(email), { method: 'DELETE' })).status === 200;
  }
  async removeMember(id: string, account: string): Promise<boolean> {
    return (await this.authed(this.dev(id) + '/members/' + encodeURIComponent(account), { method: 'DELETE' })).status === 200;
  }
  /** "Only my account" on or off (the owner only). Returns the new state, or an error word. */
  async setLock(id: string, on: boolean): Promise<{ locked: boolean; key?: string } | 'owner' | 'offline' | 'failed'> {
    const r = await this.authed(this.dev(id) + '/lock', { method: 'POST', json: { on } });
    if (r.status === 200) return r.body as { locked: boolean; key?: string };
    if (r.status === 403) return 'owner';
    if (r.status === 503 || r.status === 504) return 'offline';
    return 'failed';
  }

  /** Removes a decoration from the account (the owner's own phones lose remote access to it). */
  async unlink(id: string): Promise<boolean> {
    const t = await this.ready();
    if (!t) return false;
    const r = await this.call('/api/account/devices/' + encodeURIComponent(id), { method: 'DELETE', headers: { Authorization: 'Bearer ' + t } });
    return r.status === 200 || r.status === 404;
  }
}
