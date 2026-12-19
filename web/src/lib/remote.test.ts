import { describe, expect, it } from 'vitest';
import { RemoteClient, RemoteSession, TOKEN_KEY, pairCodeFromHash, pairLink, remoteUpload } from './remote';

function store(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}
type Call = { url: string; init: RequestInit };
function fakeFetch(answer: (url: string, init: RequestInit) => { status: number; body?: unknown }) {
  const calls: Call[] = [];
  const f = async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const a = answer(url, init);
    return new Response(a.body === undefined ? null : JSON.stringify(a.body), { status: a.status });
  };
  return { f, calls };
}
const auth = (c: Call) => new Headers(c.init.headers).get('Authorization');

describe('pairing link', () => {
  it('reads the code from the hash and builds the link', () => {
    expect(pairCodeFromHash('#p=abcDEF_-0123456789xyz')).toBe('abcDEF_-0123456789xyz');
    expect(pairLink('https://lights.perkuno.eu/', 'CODE')).toBe('https://lights.perkuno.eu/#p=CODE');
  });
  it('ignores anything that is not a code', () => {
    for (const h of ['', '#', '#d=192.168.1.5', '#p=short', '#p=has space in the code 123', '#p=<script>alert(1)</script>']) expect(pairCodeFromHash(h)).toBeNull();
  });
});

describe('RemoteSession', () => {
  it('claim stores the token; a refused code stores nothing', async () => {
    const s = store();
    const { f, calls } = fakeFetch((_, init) => (JSON.parse(String(init.body)).code === 'good-code-0123456789' ? { status: 200, body: { token: 'T'.repeat(43) } } : { status: 403, body: { error: 'code' } }));
    const ses = new RemoteSession(s, f);
    expect(await ses.claim('bad-code-0123456789')).toBe('code');
    expect(ses.token).toBeNull();
    expect(s.m.has(TOKEN_KEY)).toBe(false);
    expect(await ses.claim('good-code-0123456789', 'iPhone')).toBe('ok');
    expect(s.m.get(TOKEN_KEY)).toBe('T'.repeat(43));
    expect(calls[1].url).toBe('/api/claim');
    expect(auth(calls[1])).toBeNull();
  });

  it('reports a full decoration and a failed connection', async () => {
    expect(await new RemoteSession(store(), fakeFetch(() => ({ status: 409 })).f).claim('x')).toBe('full');
    expect(await new RemoteSession(store(), async () => Promise.reject(new Error('offline'))).claim('x')).toBe('failed');
  });

  it('sends the token to the relay only, never to another host', async () => {
    const { f, calls } = fakeFetch(() => ({ status: 200, body: {} }));
    const ses = new RemoteSession(store({ [TOKEN_KEY]: 'secret-token' }), f);
    await ses.fetch('/api/d/json');
    await ses.fetch('https://raw.githubusercontent.com/kornelijusp/perkuno-lights/ota/PERKUNO_SLWF03.json');
    expect(auth(calls[0])).toBe('Bearer secret-token');
    expect(auth(calls[1])).toBeNull();
  });

  it('a 401 from the relay means this phone was unlinked', async () => {
    let lost = 0;
    const ses = new RemoteSession(store({ [TOKEN_KEY]: 'old' }), fakeFetch(() => ({ status: 401 })).f);
    ses.onAuthLost = () => lost++;
    await ses.fetch('/api/d/json/state');
    expect(lost).toBe(1);
  });

  it('unlinking this phone removes the token even without a connection', async () => {
    const s = store({ [TOKEN_KEY]: 'tok' });
    const ses = new RemoteSession(s, async () => Promise.reject(new Error('offline')));
    await ses.unlinkThisPhone();
    expect(ses.token).toBeNull();
    expect(s.m.has(TOKEN_KEY)).toBe(false);
  });
});

describe('RemoteClient', () => {
  class FakeWs {
    static last: FakeWs;
    readyState = 0;
    sent: string[] = [];
    onopen: ((ev: unknown) => void) | null = null;
    onclose: ((ev: { code?: number }) => void) | null = null;
    onerror: ((ev: unknown) => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    constructor(readonly url: string) {
      FakeWs.last = this;
    }
    send(s: string) {
      this.sent.push(s);
    }
    close() {}
  }
  const loc = { protocol: 'https:', host: 'lights.perkuno.eu' };

  it('talks to /api/d, saves favourites as JSON and knows no neighbours', async () => {
    const { f, calls } = fakeFetch(() => ({ status: 200, body: { nodes: [{ ip: '1.2.3.4' }] } }));
    const c = new RemoteClient(new RemoteSession(store({ [TOKEN_KEY]: 'tok' }), f));
    await c.getJson('/json/info');
    await c.upload('/fav.json', '["s:candles"]');
    expect(await c.getNodes()).toEqual([]);
    expect(calls.map((x) => `${x.init.method ?? 'GET'} ${x.url}`)).toEqual(['GET /api/d/json/info', 'POST /api/d/fav.json']);
    expect(calls[1].init.body).toBe('["s:candles"]');
    expect(calls.every((x) => auth(x) === 'Bearer tok')).toBe(true);
  });

  it('opens the relay socket, sends the token first and reacts to being unlinked', () => {
    let lost = 0;
    const ses = new RemoteSession(store({ [TOKEN_KEY]: 'tok' }), fakeFetch(() => ({ status: 200, body: {} })).f);
    ses.onAuthLost = () => lost++;
    const c = new RemoteClient(ses, { WebSocket: FakeWs, location: loc });
    c.connect(() => {}, () => {});
    const ws = FakeWs.last;
    expect(ws.url).toBe('wss://lights.perkuno.eu/api/ws');
    ws.readyState = 1;
    ws.onopen?.({});
    expect(ws.sent).toEqual(['{"token":"tok"}']);
    ws.onclose?.({ code: 1006 });
    expect(lost).toBe(0);
    c.close();
    c.connect(() => {}, () => {});
    FakeWs.last.onclose?.({ code: 4401 });
    expect(lost).toBe(1);
    c.close();
  });

  it('firmware goes to the relay with its checksum', async () => {
    const { f, calls } = fakeFetch(() => ({ status: 200, body: { success: true } }));
    const up = remoteUpload(new RemoteSession(store({ [TOKEN_KEY]: 'tok' }), f));
    await up(new Uint8Array([0xe9, 1, 2]), 'ab'.repeat(32));
    const h = new Headers(calls[0].init.headers);
    expect(calls[0].url).toBe('/api/d/update');
    expect(h.get('x-sha256')).toBe('ab'.repeat(32));
    expect(h.get('Authorization')).toBe('Bearer tok');
  });
});
