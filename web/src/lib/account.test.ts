import { describe, expect, it } from 'vitest';
import { Account } from './account';
import { RemoteClient, RemoteSession } from './remote';

function mem(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } as Storage;
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const sessionBody = (n = 1) => ({ access_token: 'A' + n, refresh_token: 'R' + n, expires_in: 3600, user: { email: 'jonas@example.com' } });

/** A fake sign-in service + relay that records every call. */
function server(routes: Record<string, (init: RequestInit) => Response>) {
  const calls: { url: string; method: string; auth: string | null; body: unknown }[] = [];
  const f = async (url: string, init: RequestInit = {}) => {
    const h = new Headers(init.headers);
    calls.push({ url, method: init.method ?? 'GET', auth: h.get('Authorization'), body: init.body ? JSON.parse(String(init.body)) : null });
    const key = (init.method ?? 'GET') + ' ' + url.replace('https://relay.example', '');
    const r = routes[key];
    if (!r) throw new Error('no route ' + key);
    return r(init);
  };
  return { f, calls };
}

describe('Account', () => {
  it('signs in, keeps the session on the phone, and sends the token only to the relay', async () => {
    const st = mem();
    const s = server({ 'POST /auth/v1/token?grant_type=password': () => json(200, sessionBody()), 'GET /api/account/devices': () => json(200, { devices: [{ id: 'd1', name: 'Aurora', fw: '0.6.1', online: true }] }) });
    let now = 1_000_000;
    const a = new Account('https://relay.example', st, s.f, () => now);
    expect(await a.signIn(' jonas@example.com ', 'slaptazodis')).toBeNull();
    expect(s.calls[0].body).toEqual({ email: 'jonas@example.com', password: 'slaptazodis' });
    expect(a.email).toBe('jonas@example.com');
    expect(a.token()).toBe('A1');
    expect(await a.devices()).toEqual([{ id: 'd1', name: 'Aurora', fw: '0.6.1', online: true }]);
    expect(s.calls[1].auth).toBe('Bearer A1');
    // the session survives a restart of the app
    expect(new Account('https://relay.example', st, s.f, () => now).token()).toBe('A1');
    // a token about to run out is not handed out
    now += 3600_000 - 30_000;
    expect(a.token()).toBeNull();
    a.drop();
  });

  it('maps the sign-in service errors to plain reasons', async () => {
    const cases: [Response, string | null][] = [
      [json(400, { error_code: 'invalid_credentials' }), 'credentials'],
      [json(400, { error_code: 'email_not_confirmed' }), 'unconfirmed'],
      [json(429, { error_code: 'over_request_rate_limit' }), 'limit'],
      [json(500, {}), 'failed'],
    ];
    for (const [res, want] of cases) {
      const a = new Account('https://relay.example', mem(), async () => res.clone());
      expect(await a.signIn('a@b.lt', '12345678')).toBe(want);
    }
    const offline = new Account('https://relay.example', mem(), async () => Promise.reject(new Error('offline')));
    expect(await offline.signIn('a@b.lt', '12345678')).toBe('network');
  });

  it('new account: sign up, then the code from the e-mail signs in', async () => {
    const s = server({
      'POST /auth/v1/signup': () => json(200, { id: 'u', identities: [{ id: 'i' }] }),
      'POST /auth/v1/verify': (init) => (JSON.parse(String(init.body)).token === '12345678' ? json(200, sessionBody(2)) : json(403, { error_code: 'otp_expired' })),
    });
    const a = new Account('https://relay.example', mem(), s.f);
    expect(await a.signUp('naujas@example.com', 'ilgasslaptazodis')).toBeNull();
    expect(await a.confirm('naujas@example.com', '0000 0000', 'signup')).toBe('code');
    expect(await a.confirm('naujas@example.com', '1234 5678', 'signup')).toBeNull();
    expect(s.calls.at(-1)?.body).toEqual({ type: 'signup', email: 'naujas@example.com', token: '12345678' });
    expect(a.token()).toBe('A2');
    a.drop();
  });

  it('an e-mail that already has an account is reported, not silently "sent"', async () => {
    const a = new Account('https://relay.example', mem(), async () => json(200, { id: 'u', identities: [] }));
    expect(await a.signUp('yra@example.com', 'ilgasslaptazodis')).toBe('exists');
  });

  it('renews the session with the refresh token and signs out when it is refused', async () => {
    let now = 0;
    const st = mem();
    let refuse = false;
    const s = server({
      'POST /auth/v1/token?grant_type=password': () => json(200, sessionBody(1)),
      'POST /auth/v1/token?grant_type=refresh_token': () => (refuse ? json(400, { error_code: 'refresh_token_not_found' }) : json(200, sessionBody(3))),
    });
    const a = new Account('https://relay.example', st, s.f, () => now);
    await a.signIn('jonas@example.com', 'slaptazodis');
    now = 3600_000 - 60_000; // under five minutes left
    expect(await a.ready()).toBe('A3');
    expect(s.calls.at(-1)?.body).toEqual({ refresh_token: 'R1' });
    refuse = true;
    now += 3600_000;
    let changed: unknown = 'none';
    a.onChange = (x) => (changed = x);
    expect(await a.ready()).toBeNull();
    expect(changed).toBeNull();
    expect(st.getItem('perkuno.app.session')).toBeNull();
  });

  it('keeps the session when the renewal fails for lack of connection', async () => {
    let now = 0;
    let offline = false;
    const f = async (url: string) => {
      if (offline) throw new Error('offline');
      return json(200, sessionBody(url.includes('refresh') ? 9 : 1));
    };
    const a = new Account('https://relay.example', mem(), f, () => now);
    await a.signIn('jonas@example.com', 'slaptazodis');
    offline = true;
    now = 3600_000 - 120_000;
    await a.ready();
    expect(a.session).not.toBeNull();
    a.drop();
  });

  it('renews once even when several parts of the app ask at the same moment (a refresh token works once)', async () => {
    let now = 0;
    let renewals = 0;
    const f = async (url: string) => {
      if (url.includes('refresh')) renewals++;
      await new Promise((r) => setTimeout(r, 5));
      return json(200, url.includes('/api/') ? { devices: [] } : sessionBody(url.includes('refresh') ? 2 : 1));
    };
    const a = new Account('https://relay.example', mem(), f, () => now);
    await a.signIn('jonas@example.com', 'slaptazodis');
    now = 2 * 3600_000; // the phone slept
    const [x, y] = await Promise.all([a.ready(), a.ready(), a.devices()]);
    expect([x, y, renewals]).toEqual(['A2', 'A2', 1]);
    a.drop();
  });

  it('too many requests or a broken service do not sign the owner out', async () => {
    let now = 0;
    let status = 200;
    const a = new Account('https://relay.example', mem(), async () => (status === 200 ? json(200, sessionBody()) : json(status, { error: 'x' })), () => now);
    await a.signIn('jonas@example.com', 'slaptazodis');
    now = 2 * 3600_000;
    for (status of [429, 502, 404]) {
      expect(await a.ready()).toBeNull();
      expect(a.session, String(status)).not.toBeNull();
    }
    a.drop();
  });

  it('links a decoration with the code read at home, and deletes the account', async () => {
    const s = server({
      'POST /auth/v1/token?grant_type=password': () => json(200, sessionBody()),
      'POST /api/account/claim': () => json(200, { device: 'rid-1', name: 'Aurora' }),
      'DELETE /api/account/devices/rid-1': () => json(200, { ok: true }),
      'DELETE /api/account': () => json(200, { ok: true }),
    });
    const a = new Account('https://relay.example', mem(), s.f);
    expect(await a.link('kodas')).toBeNull(); // signed out: nothing is sent
    expect(s.calls.length).toBe(0);
    await a.signIn('jonas@example.com', 'slaptazodis');
    expect(await a.link('kodas')).toEqual({ id: 'rid-1', name: 'Aurora' });
    expect(s.calls.at(-1)).toMatchObject({ auth: 'Bearer A1', body: { code: 'kodas' } });
    expect(await a.unlink('rid-1')).toBe(true);
    expect(await a.deleteAccount()).toBe(true);
    expect(a.session).toBeNull();
  });
});

describe('RemoteSession with an account', () => {
  it('names the decoration on every relay call and in the socket hello', async () => {
    const calls: { url: string; auth: string | null; dev: string | null }[] = [];
    const f = async (url: string, init: RequestInit = {}) => {
      const h = new Headers(init.headers);
      calls.push({ url, auth: h.get('Authorization'), dev: h.get('X-Device') });
      return json(200, {});
    };
    let tok: string | null = 'JWT1';
    const s = new RemoteSession(mem(), f, { origin: 'https://relay.example', key: '', account: { token: () => tok, device: 'rid-1' } });
    await s.fetch('/api/d/json/state');
    tok = 'JWT2'; // renewed meanwhile: the next call uses the new one
    await s.fetch('/api/d/json/info');
    await s.fetch('https://raw.githubusercontent.com/x.json');
    expect(calls).toEqual([
      { url: 'https://relay.example/api/d/json/state', auth: 'Bearer JWT1', dev: 'rid-1' },
      { url: 'https://relay.example/api/d/json/info', auth: 'Bearer JWT2', dev: 'rid-1' },
      { url: 'https://raw.githubusercontent.com/x.json', auth: null, dev: null },
    ]);
    let hello = '';
    class Ws {
      readyState = 1;
      onopen: (() => void) | null = null;
      onclose = null;
      onerror = null;
      onmessage = null;
      send(m: string) {
        hello = m;
      }
      close() {}
    }
    const c = new RemoteClient(s, { WebSocket: Ws as never, location: { protocol: 'capacitor:', host: 'localhost' } });
    c.connect(() => {}, () => {});
    // the client sends the hello on open
    const ws = (c as unknown as { ws: Ws }).ws;
    ws?.onopen?.();
    expect(JSON.parse(hello || '{}')).toEqual({ token: 'JWT2', device: 'rid-1' });
  });
});

describe('sign-in with Apple / Google', () => {
  it('opens the sign-in sheet at the relay and exchanges the returned code with the verifier', async () => {
    const calls: { url: string; body: unknown }[] = [];
    const f = async (url: string, init: RequestInit = {}) => {
      calls.push({ url, body: init.body ? JSON.parse(String(init.body)) : null });
      return json(200, sessionBody(7));
    };
    const a = new Account('https://relay.example', mem(), f);
    let opened = '';
    const err = await a.oauth('google', async (url) => ((opened = url), 'eu.perkuno.lights://login?code=abc123'));
    expect(err).toBeNull();
    const u = new URL(opened);
    expect(u.origin + u.pathname).toBe('https://relay.example/auth/v1/authorize');
    expect(u.searchParams.get('provider')).toBe('google');
    expect(u.searchParams.get('redirect_to')).toBe('eu.perkuno.lights://login');
    expect(u.searchParams.get('code_challenge_method')).toBe('s256');
    const verifier = (calls[0].body as { code_verifier: string }).code_verifier;
    const want = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(u.searchParams.get('code_challenge')).toBe(want);
    expect(calls[0]).toMatchObject({ url: 'https://relay.example/auth/v1/token?grant_type=pkce', body: { auth_code: 'abc123' } });
    expect(a.token()).toBe('A7');
    a.drop();
  });

  it('closing the sheet is not an error; a return without a code is', async () => {
    const a = new Account('https://relay.example', mem(), async () => json(200, sessionBody()));
    expect(await a.oauth('apple', async () => null)).toBeNull();
    expect(a.session).toBeNull();
    expect(await a.oauth('apple', async () => 'eu.perkuno.lights://login?error=access_denied')).toBe('failed');
  });
});

describe('a session that outlives its token', () => {
  const setup = (refuse: (t: string) => boolean, renewed: string | null) => {
    let tok: string | null = 'OLD';
    let lost = 0;
    const used: string[] = [];
    const f = async (_u: string, init: RequestInit = {}) => {
      const t = new Headers(init.headers).get('Authorization')!.slice(7);
      used.push(t);
      return json(refuse(t) ? 401 : 200, {});
    };
    const s = new RemoteSession(mem(), f, { origin: 'https://relay.example', key: '', account: { token: () => tok, ready: async () => tok, renew: async () => ((tok = renewed), !!renewed), signedIn: () => true, device: 'rid-1' } });
    s.onAuthLost = () => lost++;
    return { s, used, lost: () => lost, setTok: (t: string | null) => (tok = t) };
  };
  it('an old token is renewed and the request repeated: the page stays open', async () => {
    const x = setup((t) => t === 'OLD', 'NEW');
    expect((await x.s.fetch('/api/d/json/state')).status).toBe(200);
    expect(x.used).toEqual(['OLD', 'NEW']);
    expect(x.lost()).toBe(0);
  });
  it('refused with a new token too: the decoration is no longer in the account', async () => {
    const x = setup(() => true, 'NEW');
    await x.s.fetch('/api/d/json/state');
    expect(x.lost()).toBe(1);
  });
  it('no token because the phone is offline is not "unlinked"', async () => {
    const x = setup(() => false, null);
    x.setTok(null);
    await expect(x.s.fetch('/api/d/json/state')).rejects.toThrow('no account token');
    x.s.refused(); // the relay closed the socket with 4401 for the same reason
    expect(x.lost()).toBe(0);
  });
  it('leaving goes through the account, so the relay passes the ownership on', async () => {
    const left: string[] = [];
    const s = new RemoteSession(mem(), async () => json(200, {}), { origin: '', key: '', account: { token: () => 'T', unlink: async (d) => (left.push(d), true), device: 'rid-1' } });
    expect(await s.unlinkThisPhone()).toBe(true);
    expect(left).toEqual(['rid-1']);
  });
});
