import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { OTA_BASE, UpdateError, channelName, checkUpdate, compareVersions, installUpdate, isManifest, isNewer, otaBase, sha256Hex, type Manifest, type Step } from './update';
import type { WledInfo } from './wled/types';

const info = (fw = '0.4.0', ui = '0.4.0', release = 'PERKUNO_SLWF03'): WledInfo =>
  ({ ver: '16.0.1', name: 'Aurora', leds: { count: 10 }, release, perkuno: { fw, ui, full: '/?wled' } }) as WledInfo;

const image = (extra = 0) => {
  const b = new Uint8Array(120_000 + extra);
  b[0] = 0xe9;
  for (let i = 1; i < b.length; i++) b[i] = (i * 31) & 255;
  return b;
};
const hash = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const manifest = (b: Uint8Array, over: Partial<Manifest> = {}): Manifest => ({
  fw: '0.5.0', ui: '0.5.0', wled: '16.0.1', release: 'PERKUNO_SLWF03', file: 'fw.bin', size: b.length, sha256: hash(b), ...over,
});

/** Fake network: OTA host + decoration. Records what reached the decoration. */
function net(opts: { bin?: Uint8Array; manifest?: unknown; updateStatus?: number; after?: { fw: string; ui: string }; binStatus?: number }) {
  const calls: string[] = [];
  let uploaded: Uint8Array | null = null;
  const f = async (url: string, init?: RequestInit): Promise<Response> => {
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    if (url.endsWith('.json') && url.startsWith('https://ota/')) return new Response(JSON.stringify(opts.manifest), { status: opts.manifest === undefined ? 404 : 200 });
    if (url === 'https://ota/fw.bin') return new Response(opts.bin as BodyInit, { status: opts.binStatus ?? 200 });
    if (url === 'http://dev/update') {
      const file = (init!.body as FormData).get('update') as File;
      uploaded = new Uint8Array(await file.arrayBuffer());
      return new Response('', { status: opts.updateStatus ?? 200 });
    }
    if (url === 'http://dev/json/info') return new Response(JSON.stringify(info(opts.after?.fw ?? '0.4.0', opts.after?.ui ?? '0.4.0')));
    throw new Error('unexpected ' + url);
  };
  return { f, calls, uploaded: () => uploaded };
}

describe('compareVersions', () => {
  it('orders numerically, not as text', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBe(1);
    expect(compareVersions('0.4.0', '0.4.0')).toBe(0);
    expect(compareVersions('0.4', '0.4.1')).toBe(-1);
  });
  it('a release is newer than its pre-release', () => {
    expect(compareVersions('0.5.0', '0.5.0-rc1')).toBe(1);
    expect(compareVersions('0.5.0-rc1', '0.4.9')).toBe(1);
    expect(compareVersions('0.5.0-rc1', '0.5.0-rc2')).toBe(-1);
  });
  it('unknown versions are oldest', () => {
    expect(compareVersions(undefined, '0.0.1')).toBe(-1);
  });
});

describe('sha256Hex', () => {
  it('matches known vectors', () => {
    expect(sha256Hex(new Uint8Array())).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex(new TextEncoder().encode('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('matches node crypto around block boundaries and for a firmware-sized buffer', () => {
    for (const n of [55, 56, 63, 64, 65, 119, 120, 1000]) {
      const b = image().subarray(0, n);
      expect(sha256Hex(b), String(n)).toBe(hash(b));
    }
    const big = image(1_300_000);
    expect(sha256Hex(big)).toBe(hash(big));
  });
});

describe('manifest', () => {
  const m = manifest(image());
  it('accepts a good manifest and rejects paths, URLs and bad hashes', () => {
    expect(isManifest(m)).toBe(true);
    expect(isManifest({ ...m, file: '../x.bin' })).toBe(false);
    expect(isManifest({ ...m, file: 'https://evil/x.bin' })).toBe(false);
    expect(isManifest({ ...m, sha256: 'abc' })).toBe(false);
    expect(isManifest({ ...m, size: 10 })).toBe(false);
    expect(isManifest(null)).toBe(false);
  });
  it('is newer only for the same board and a higher version', () => {
    expect(isNewer(m, info('0.4.0'))).toBe(true);
    expect(isNewer(m, info('0.5.0-rc1', '0.5.0'))).toBe(true);
    expect(isNewer(m, info('0.5.0', '0.5.0'))).toBe(false);
    expect(isNewer(m, info('0.6.0', '0.6.0'))).toBe(false);
    expect(isNewer({ ...m, ui: '0.5.1' }, info('0.5.0', '0.5.0'))).toBe(true);
    expect(isNewer(m, info('0.4.0', '0.4.0', 'OTHER_BOARD'))).toBe(false);
    expect(isNewer(m, { ver: '16.0.1', name: 'x', leds: { count: 1 }, release: 'PERKUNO_SLWF03' } as WledInfo)).toBe(false);
  });
});

describe('otaBase', () => {
  it('uses the public address unless a valid override is stored', () => {
    expect(otaBase()).toBe(OTA_BASE);
    expect(otaBase({ getItem: () => null })).toBe(OTA_BASE);
    expect(otaBase({ getItem: () => 'javascript:alert(1)' })).toBe(OTA_BASE);
    expect(otaBase({ getItem: () => 'http://127.0.0.1:8901/__ota' })).toBe('http://127.0.0.1:8901/__ota/');
  });
});

describe('checkUpdate', () => {
  it('asks for the manifest of this board and returns it when newer', async () => {
    const n = net({ manifest: manifest(image()) });
    const m = await checkUpdate(info('0.4.0'), 'https://ota/', n.f);
    expect(m?.fw).toBe('0.5.0');
    expect(n.calls).toEqual(['GET https://ota/PERKUNO_SLWF03.json']);
  });
  it('returns null when up to date and for a stock WLED', async () => {
    expect(await checkUpdate(info('0.5.0', '0.5.0'), 'https://ota/', net({ manifest: manifest(image()) }).f)).toBeNull();
    const stock = net({ manifest: manifest(image()) });
    expect(await checkUpdate({ ver: '16.0.1', name: 'x', leds: { count: 1 } } as WledInfo, 'https://ota/', stock.f)).toBeNull();
    expect(stock.calls).toEqual([]);
  });
  it('reports a missing or malformed manifest', async () => {
    await expect(checkUpdate(info(), 'https://ota/', net({}).f)).rejects.toMatchObject({ code: 'manifest' });
    await expect(checkUpdate(info(), 'https://ota/', net({ manifest: { fw: '9' } }).f)).rejects.toMatchObject({ code: 'manifest' });
    await expect(checkUpdate(info(), 'https://ota/', async () => { throw new TypeError('net'); })).rejects.toMatchObject({ code: 'offline' });
  });
});

describe('installUpdate', () => {
  const fast = { rebootTimeoutMs: 300, pollMs: 10 };
  it('downloads, verifies, uploads and waits for the new version', async () => {
    const bin = image();
    const n = net({ bin, after: { fw: '0.5.0', ui: '0.5.0' } });
    const steps: Step[] = [];
    await installUpdate('http://dev', 'https://ota/', manifest(bin), { fetch: n.f, onStep: (s) => steps.push(s), ...fast });
    expect(steps).toEqual(['download', 'verify', 'upload', 'reboot', 'done']);
    expect(hash(n.uploaded()!)).toBe(hash(bin));
  });
  it.each([
    ['wrong hash', (b: Uint8Array) => manifest(b, { sha256: 'a'.repeat(64) })],
    ['wrong size', (b: Uint8Array) => manifest(b, { size: b.length + 1 })],
  ])('sends nothing to the decoration on %s', async (_n, mk) => {
    const bin = image();
    const n = net({ bin });
    await expect(installUpdate('http://dev', 'https://ota/', mk(bin), { fetch: n.f, ...fast })).rejects.toMatchObject({ code: 'checksum' });
    expect(n.calls.some((c) => c.includes('http://dev'))).toBe(false);
  });
  it('sends nothing when the file is not an ESP32 image', async () => {
    const bin = image();
    bin[0] = 0x1f;
    const n = net({ bin });
    await expect(installUpdate('http://dev', 'https://ota/', manifest(bin), { fetch: n.f, ...fast })).rejects.toMatchObject({ code: 'checksum' });
    expect(n.uploaded()).toBeNull();
  });
  it('reports a failed download without touching the decoration', async () => {
    const n = net({ bin: image(), binStatus: 404 });
    await expect(installUpdate('http://dev', 'https://ota/', manifest(image()), { fetch: n.f, ...fast })).rejects.toMatchObject({ code: 'download' });
    expect(n.calls.some((c) => c.includes('http://dev'))).toBe(false);
  });
  it('reports a rejected upload', async () => {
    const bin = image();
    const n = net({ bin, updateStatus: 500 });
    await expect(installUpdate('http://dev', 'https://ota/', manifest(bin), { fetch: n.f, ...fast })).rejects.toMatchObject({ code: 'rejected' });
  });
  it('times out when the old version keeps answering', async () => {
    const bin = image();
    const n = net({ bin, after: { fw: '0.4.0', ui: '0.4.0' } });
    const e = await installUpdate('http://dev', 'https://ota/', manifest(bin), { fetch: n.f, ...fast }).catch((x) => x);
    expect(e).toBeInstanceOf(UpdateError);
    expect(e.code).toBe('timeout');
  });
});

describe('product model (fw 0.8.0+)', () => {
  const withModel = (code = 'AUR-Q4'): WledInfo => ({ ...info('0.8.0', '0.13.3'), perkuno: { fw: '0.8.0', ui: '0.13.3', full: '/?wled', model: { code, name: 'Aurora Quad', ok: true } } }) as WledInfo;
  it('the channel is the model; without a model the board release name', () => {
    expect(channelName(withModel())).toBe('AUR-Q4');
    expect(channelName(info())).toBe('PERKUNO_SLWF03');
    expect(channelName(withModel('../x'))).toBe('PERKUNO_SLWF03');
  });
  it('a decoration with a model takes only builds of its own model', () => {
    const b = image();
    expect(isNewer(manifest(b, { fw: '0.8.1', model: 'AUR-Q4' }), withModel())).toBe(true);
    expect(isNewer(manifest(b, { fw: '0.8.1', model: 'AUR-X1' }), withModel())).toBe(false);
    expect(isNewer(manifest(b, { fw: '0.8.1' }), withModel())).toBe(false);
  });
  it('an older decoration without a model can move to a model build of its board', () => {
    expect(isNewer(manifest(image(), { fw: '0.8.0', model: 'AUR-Q4' }), info('0.7.1', '0.11.0'))).toBe(true);
  });
  it('reads the manifest from the model channel', async () => {
    const b = image();
    const seen: string[] = [];
    const f = async (url: string) => (seen.push(url), new Response(JSON.stringify(manifest(b, { fw: '0.8.1', model: 'AUR-Q4' }))));
    expect((await checkUpdate(withModel(), 'https://ota/', f))?.fw).toBe('0.8.1');
    expect(seen).toEqual(['https://ota/AUR-Q4.json']);
  });
});

