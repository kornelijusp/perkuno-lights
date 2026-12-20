// "Only my account" at home (firmware perkuno_lock.cpp): the phone proves it holds the decoration's lock key without
// sending it – GET /perkuno/nonce, then GET /perkuno/login?n=&p= with p = HMAC-SHA256(key, "perkuno-login:" + n) –
// and gets a session that it adds to every request (?ps=). The key comes from the relay, to linked accounts only.
import { sha256Hex } from './update';

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const utf8 = (s: string) => new TextEncoder().encode(s);
const fromHex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (b) => parseInt(b, 16));

/** HMAC-SHA256 (RFC 2104) as hex; plain JS, because a page served over http:// has no crypto.subtle. */
export function hmacSha256Hex(key: string, msg: string): string {
  let k = utf8(key);
  if (k.length > 64) k = fromHex(sha256Hex(k));
  const pad = (x: number) => Uint8Array.from({ length: 64 }, (_, i) => (k[i] ?? 0) ^ x);
  const m = utf8(msg);
  const inner = new Uint8Array(64 + m.length);
  inner.set(pad(0x36));
  inner.set(m, 64);
  const outer = new Uint8Array(96);
  outer.set(pad(0x5c));
  outer.set(fromHex(sha256Hex(inner)), 64);
  return sha256Hex(outer);
}

/** A session for a locked decoration at `base` (http://ip), or null (wrong key, not locked, unreachable). */
export async function localLogin(base: string, key: string, f: FetchLike = fetch, timeoutMs = 4000): Promise<string | null> {
  const get = async (path: string) => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await f(base + path, { signal: ctl.signal, cache: 'no-store' });
      return r.ok ? ((await r.json()) as Record<string, unknown>) : null;
    } catch {
      return null;
    } finally {
      clearTimeout(t);
    }
  };
  const n = (await get('/perkuno/nonce'))?.n;
  if (typeof n !== 'string' || !/^[\w-]{8,64}$/.test(n)) return null;
  const p = hmacSha256Hex(key, 'perkuno-login:' + n);
  const s = (await get(`/perkuno/login?n=${encodeURIComponent(n)}&p=${p}`))?.s;
  return typeof s === 'string' && /^[\w-]{16,64}$/.test(s) ? s : null;
}
