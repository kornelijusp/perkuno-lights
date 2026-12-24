import { describe, expect, it } from 'vitest';
import { AppStore, probe, route, scan, tokenKey, type Saved } from './appstore';
import { RemoteClient, RemoteSession } from './remote';

function mem(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } as Storage;
}
const info = (mac: string, name = 'Aurora') => new Response(JSON.stringify({ ver: '16.0.1', mac, name }));
const AURORA: Saved = { id: 'aabbccddeeff', name: 'Aurora', ip: '192.168.1.20' };

describe('AppStore', () => {
  it('remembers decorations by MAC and survives broken storage', () => {
    const s = new AppStore(mem());
    expect(s.list()).toEqual([]);
    s.put(AURORA);
    s.put({ ...AURORA, ip: '192.168.1.33' });
    expect(s.list()).toEqual([{ ...AURORA, ip: '192.168.1.33' }]);
    s.patch(AURORA.id, { noauto: true });
    expect(s.list()[0].noauto).toBe(true);
    const bad = mem();
    bad.setItem('perkuno.app.devices', '{oops');
    expect(new AppStore(bad).list()).toEqual([]);
  });

  it('keeps one token per decoration', () => {
    const st = mem();
    const s = new AppStore(st);
    st.setItem(tokenKey('a'), 'T');
    expect(s.hasToken('a')).toBe(true);
    expect(s.hasToken('b')).toBe(false);
    s.dropToken('a');
    expect(s.hasToken('a')).toBe(false);
  });
});

describe('probe', () => {
  it('accepts only addresses and only WLED answers', async () => {
    let asked = '';
    const f = async (u: string) => ((asked = u), info('AABBCCDDEEFF'));
    expect(await probe('evil.example.com', f)).toBeNull();
    expect(asked).toBe('');
    expect(await probe('192.168.1.20', f)).toEqual({ id: 'aabbccddeeff', name: 'Aurora', ip: '192.168.1.20' });
    expect(await probe('192.168.1.20', async () => info('aa:bb'))).toBeNull();
    // a locked decoration tells only its MAC
    const locked = async () => new Response(JSON.stringify({ locked: true, mac: 'aabbccddeeff', name: '' }));
    expect(await probe('192.168.1.20', locked)).toEqual({ id: 'aabbccddeeff', name: '', ip: '192.168.1.20', locked: true });
    expect(await route(AURORA, [], true, locked)).toEqual({ via: 'home', ip: AURORA.ip, name: 'Aurora', locked: true });
    expect(asked).toBe('http://192.168.1.20/json/info');
    expect(await probe('192.168.1.20', async () => new Response('{"hello":1}'))).toBeNull();
    expect(await probe('192.168.1.20', async () => Promise.reject(new Error('down')))).toBeNull();
  });
});

describe('route', () => {
  it('goes direct at home', async () => {
    expect(await route(AURORA, [], true, async () => info(AURORA.id))).toEqual({ via: 'home', ip: AURORA.ip, name: 'Aurora' });
  });

  it('follows the decoration to a new address', async () => {
    const f = async (u: string) => (u.includes('192.168.1.44') ? info(AURORA.id, 'Aurora 2') : Promise.reject(new Error('gone')));
    expect(await route(AURORA, [{ ...AURORA, ip: '192.168.1.44' }], false, f)).toEqual({ via: 'home', ip: '192.168.1.44', name: 'Aurora 2' });
  });

  it('never treats another device at the saved address as this decoration', async () => {
    const stranger = async () => info('112233445566', 'Someone else');
    expect(await route(AURORA, [], true, stranger)).toEqual({ via: 'away' });
    expect(await route(AURORA, [], false, stranger)).toEqual({ via: 'none' });
  });

  it('uses the relay away from home only when this phone is linked', async () => {
    const down = async () => Promise.reject(new Error('timeout'));
    expect(await route(AURORA, [], true, down)).toEqual({ via: 'away' });
    expect(await route(AURORA, [], false, down)).toEqual({ via: 'none' });
  });
});

describe('scan', () => {
  it('reads addresses from the shell plugin and drops anything that is not an address', async () => {
    const w = { Capacitor: { isNativePlatform: () => true, nativePromise: async () => ({ devices: [{ ip: '192.168.1.20' }, { ip: '192.168.1.20' }, { ip: 'x.local' }, {}], denied: false }) } };
    expect(await scan(w)).toEqual({ ips: ['192.168.1.20'], denied: false });
  });
  it('reports a refused local network permission', async () => {
    const w = { Capacitor: { isNativePlatform: () => true, nativePromise: async () => ({ devices: [], denied: true }) } };
    expect(await scan(w)).toEqual({ ips: [], denied: true });
  });
  it('finds nothing in a plain browser', async () => {
    expect(await scan({})).toEqual({ ips: [], denied: false });
  });
});

describe('RemoteSession in the app', () => {
  it('names the relay and sends the token only there', async () => {
    const st = mem();
    const calls: { url: string; auth: string | null }[] = [];
    const f = async (url: string, init: RequestInit = {}) => {
      calls.push({ url, auth: new Headers(init.headers).get('Authorization') });
      return new Response(JSON.stringify(url.endsWith('/api/claim') ? { token: 'TOK' } : {}));
    };
    const s = new RemoteSession(st, f, { origin: 'https://relay.example', key: tokenKey('a') });
    expect(await s.claim('c'.repeat(20), 'iPhone')).toBe('ok');
    expect(st.getItem(tokenKey('a'))).toBe('TOK');
    expect(st.getItem('perkuno.remote.token')).toBeNull();
    await s.fetch('/api/d/json');
    await s.fetch('https://raw.githubusercontent.com/x.json');
    expect(calls).toEqual([
      { url: 'https://relay.example/api/claim', auth: null },
      { url: 'https://relay.example/api/d/json', auth: 'Bearer TOK' },
      { url: 'https://raw.githubusercontent.com/x.json', auth: null },
    ]);
    s.forget();
    expect(st.getItem(tokenKey('a'))).toBeNull();
  });

  it('opens the socket at the relay, not at the app address', () => {
    let url = '';
    class Ws {
      readyState = 0;
      onopen = null;
      onclose = null;
      onerror = null;
      onmessage = null;
      constructor(u: string) {
        url = u;
      }
      send() {}
      close() {}
    }
    const s = new RemoteSession(mem(), async () => new Response('{}'), { origin: 'https://relay.example', key: 'k' });
    new RemoteClient(s, { WebSocket: Ws, location: { protocol: 'capacitor:', host: 'localhost' } }).connect(() => {}, () => {});
    expect(url).toBe('wss://relay.example/api/ws');
  });
});

describe('rooms and order', () => {
  it('groups by room in list order and moves within a room only', async () => {
    const { AppStore, byRoom } = await import('./appstore');
    const mem = new Map<string, string>();
    const st = new AppStore({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) });
    for (const [id, room] of [['a', 'Svetainė'], ['b', ''], ['c', 'Svetainė'], ['d', 'Virtuvė']] as const) st.put({ id, name: id, ip: '', room: room || undefined });
    expect(byRoom(st.list()).map((g) => [g.room, g.items.map((x) => x.id).join('')])).toEqual([['', 'b'], ['Svetainė', 'ac'], ['Virtuvė', 'd']]);
    st.move('c', -1); // jumps over b (other room)
    expect(st.list().map((x) => x.id).join('')).toBe('cbad');
    st.move('c', -1); // already first in its room
    expect(st.list().map((x) => x.id).join('')).toBe('cbad');
    st.patch('d', { room: 'Svetainė' });
    expect(byRoom(st.list()).find((g) => g.room === 'Svetainė')!.items.map((x) => x.id).join('')).toBe('cad');
    st.current = 'a';
    st.forget('a');
    expect(st.list().map((x) => x.id).join('')).toBe('cbd');
    expect(st.current).toBeNull();
  });
});

describe('route when the network changes', () => {
  it('tries the found and the saved address at once and once more before going away', async () => {
    const { route } = await import('./appstore');
    let calls = 0;
    const d = { id: 'aabbccddeeff', name: 'Aurora', ip: '192.168.1.20' };
    // first round fails (Wi-Fi just joined), the second answers
    const f = async (u: string) => {
      calls++;
      if (calls <= 2) throw new Error('not yet');
      return new Response(JSON.stringify({ mac: 'aabbccddeeff', ver: '16.0.1', name: 'Aurora' }));
    };
    const r = await route(d, [{ ...d, ip: '192.168.1.44' }], true, f);
    expect(r).toMatchObject({ via: 'home' });
    expect(calls).toBeGreaterThanOrEqual(3);
    const away = await route(d, [], true, async () => Promise.reject(new Error('mobile data')));
    expect(away).toEqual({ via: 'away' });
  });
});

describe('route is quick', () => {
  const d = { id: 'aabbccddeeff', name: 'Aurora', ip: '192.168.1.20' };
  const here = () => new Response(JSON.stringify({ mac: d.id, ver: '16.0.1', name: 'Aurora' }));
  const silent = (_u: string, i?: RequestInit) => new Promise<Response>((_, no) => i?.signal?.addEventListener('abort', () => no(new Error('aborted'))));

  it('at home the account is not asked at all (the internet may be down)', async () => {
    let asked = 0;
    expect(await route(d, [], async () => (asked++, true), async () => here())).toMatchObject({ via: 'home' });
    expect(asked).toBe(0);
  });
  it('does not wait for an old address that gives no answer', async () => {
    const t = Date.now();
    const r = await route(d, [{ ...d, ip: '192.168.1.44' }], true, (u, i) => (u.includes('.44/') ? Promise.resolve(here()) : silent(u, i)));
    expect(r).toMatchObject({ via: 'home', ip: '192.168.1.44' });
    expect(Date.now() - t).toBeLessThan(500);
  });
  it('mobile data that swallows home addresses: the relay after a moment, not after two full time limits', async () => {
    const t = Date.now();
    expect(await route(d, [], true, silent, 3500, 200)).toEqual({ via: 'away' });
    expect(Date.now() - t).toBeLessThan(1000);
  });
  it('without an account the slow home answer is still waited for', async () => {
    const slow = () => new Promise<Response>((r) => setTimeout(() => r(here()), 300));
    expect(await route(d, [], false, slow, 3500, 100)).toMatchObject({ via: 'home' });
  });
});
