import { afterEach, describe, expect, it, vi } from 'vitest';
import { WledClient, normalizeBase, wsUrl } from './client';

class FakeWs {
  static last: FakeWs | null = null;
  readyState = 0;
  sent: string[] = [];
  onopen: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  constructor(readonly url: string) {
    FakeWs.last = this;
  }
  send(s: string) {
    this.sent.push(s);
  }
  close() {
    this.readyState = 3;
    this.onclose?.({});
  }
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
}

const loc = { protocol: 'http:', host: 'dekoracija.local' };

afterEach(() => vi.useRealTimers());

describe('addresses', () => {
  it('normalizes hosts', () => {
    expect(normalizeBase('')).toBe('');
    expect(normalizeBase('192.168.1.5/')).toBe('http://192.168.1.5');
    expect(normalizeBase('https://x.lt')).toBe('https://x.lt');
  });
  it('builds ws urls for same-origin and remote devices', () => {
    expect(wsUrl('', loc)).toBe('ws://dekoracija.local/ws');
    expect(wsUrl('', { protocol: 'https:', host: 'a' })).toBe('wss://a/ws');
    expect(wsUrl('http://10.0.0.2', loc)).toBe('ws://10.0.0.2/ws');
  });
});

describe('WledClient', () => {
  it('sends over the WebSocket when it is open, otherwise HTTP POST /json/state', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetch = async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response('{"success":true}', { status: 200 });
    };
    const c = new WledClient('http://10.0.0.2', { fetch, WebSocket: FakeWs, location: loc });
    await c.send({ on: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://10.0.0.2/json/state');
    expect(calls[0].init?.method).toBe('POST');
    expect(calls[0].init?.body).toBe('{"on":true}');

    const status: string[] = [];
    const msgs: unknown[] = [];
    c.connect((m) => msgs.push(m), (s) => status.push(s));
    FakeWs.last!.open();
    await c.send({ bri: 10 });
    expect(FakeWs.last!.sent).toEqual(['{"bri":10}']);
    expect(calls).toHaveLength(1);

    FakeWs.last!.onmessage!({ data: '{"state":{"on":true}}' });
    FakeWs.last!.onmessage!({ data: 'not json' });
    FakeWs.last!.onmessage!({ data: new ArrayBuffer(4) });
    expect(msgs).toEqual([{ state: { on: true } }]);
    expect(status).toEqual(['connecting', 'open']);
    c.close();
  });

  it('reconnects with backoff after the socket drops, and stops after close()', () => {
    vi.useFakeTimers();
    const c = new WledClient('', { WebSocket: FakeWs, location: loc });
    const status: string[] = [];
    c.connect(() => {}, (s) => status.push(s));
    const first = FakeWs.last!;
    first.open();
    first.close();
    expect(status.at(-1)).toBe('closed');
    vi.advanceTimersByTime(1000);
    expect(FakeWs.last).not.toBe(first);
    expect(FakeWs.last!.url).toBe('ws://dekoracija.local/ws');
    c.close();
    const afterClose = FakeWs.last;
    vi.advanceTimersByTime(60000);
    expect(FakeWs.last).toBe(afterClose);
  });

  it('throws on HTTP errors so the UI can show a failure', async () => {
    const c = new WledClient('', { fetch: async () => new Response('', { status: 401 }) });
    await expect(c.send({ on: true })).rejects.toThrow('HTTP 401');
    await expect(c.getAll()).rejects.toThrow('HTTP 401');
  });
});

describe('locked decoration (session parameter)', () => {
  it('adds ?ps= to requests and the socket, signs in again once on 401', async () => {
    let ps = 'old';
    const urls: string[] = [];
    const f = async (u: string) => {
      urls.push(u);
      return u.includes('ps=new') ? new Response('{"on":true}') : new Response('{"error":"locked"}', { status: 401 });
    };
    let relogins = 0;
    const c = new WledClient('http://10.0.0.5', { fetch: f, query: () => 'ps=' + ps, onUnauthorized: async () => ((relogins++), (ps = 'new'), true) });
    expect(await c.getJson('/json/state')).toEqual({ on: true });
    expect(urls).toEqual(['http://10.0.0.5/json/state?ps=old', 'http://10.0.0.5/json/state?ps=new']);
    expect(relogins).toBe(1);
    expect(c.url('/perkuno/x?a=1')).toBe('http://10.0.0.5/perkuno/x?a=1&ps=new');
    const opened: string[] = [];
    class FakeWs { readyState = 0; onopen = null; onclose = null; onerror = null; onmessage = null; constructor(u: string) { opened.push(u); } send() {} close() {} }
    new WledClient('http://10.0.0.5', { WebSocket: FakeWs as never, query: () => 'ps=new', location: { protocol: 'http:', host: 'x' } }).connect(() => {}, () => {});
    expect(opened).toEqual(['ws://10.0.0.5/ws?ps=new']);
    // no session option: nothing added, 401 is an error
    const plain = new WledClient('http://10.0.0.5', { fetch: f });
    await expect(plain.getJson('/json/state')).rejects.toThrow('HTTP 401');
  });
});
