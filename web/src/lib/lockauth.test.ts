import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { hmacSha256Hex, localLogin } from './lockauth';

describe('lock sign-in', () => {
  it('HMAC-SHA256 matches RFC 4231 and node', () => {
    expect(hmacSha256Hex('Jefe', 'what do ya want for nothing?')).toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
    const long = 'k'.repeat(100);
    expect(hmacSha256Hex(long, 'perkuno-login:abc')).toBe(createHmac('sha256', long).update('perkuno-login:abc').digest('hex'));
    expect(hmacSha256Hex('ąčę-raktas', 'ž')).toBe(createHmac('sha256', 'ąčę-raktas').update('ž').digest('hex'));
  });

  it('asks for a nonce, proves the key, returns the session; refuses odd answers', async () => {
    const key = 'K'.repeat(43);
    const calls: string[] = [];
    const f = async (url: string) => {
      calls.push(url);
      if (url.endsWith('/perkuno/nonce')) return new Response(JSON.stringify({ n: 'nonce12345' }));
      const p = new URL(url).searchParams.get('p');
      return p === createHmac('sha256', key).update('perkuno-login:nonce12345').digest('hex')
        ? new Response(JSON.stringify({ s: 'session-abcdefghijklmnop' }))
        : new Response('{}', { status: 403 });
    };
    expect(await localLogin('http://1.2.3.4', key, f)).toBe('session-abcdefghijklmnop');
    expect(calls[1]).toMatch(/^http:\/\/1\.2\.3\.4\/perkuno\/login\?n=nonce12345&p=[0-9a-f]{64}$/);
    expect(await localLogin('http://1.2.3.4', 'wrong'.repeat(9), f)).toBeNull();
    expect(await localLogin('http://1.2.3.4', key, async () => new Response('{"locked":false}', { status: 404 }))).toBeNull();
    expect(await localLogin('http://1.2.3.4', key, async () => new Response('{"n":"<script>"}'))).toBeNull();
  });
});
