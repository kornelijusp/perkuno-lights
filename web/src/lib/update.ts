// Firmware update from the Perkuno UI.
// The phone downloads the firmware from the public repository and uploads it to the decoration's own
// /update endpoint (the same one WLED's update page uses). The decoration itself never goes online.
// WLED's stock "Auto update" cannot do this for a custom build: it downloads through download.wled.me,
// which serves WLED's own releases only, and GitHub release assets carry no CORS headers.
import type { WledInfo } from './wled/types';

/** Branch `ota` of the public repo, served by raw.githubusercontent.com with `Access-Control-Allow-Origin: *`. */
export const OTA_BASE = 'https://raw.githubusercontent.com/kornelijusp/perkuno-lights/ota/';
/** Test hook: another base URL kept in this browser's storage (settable only from the decoration's own page). */
export const OTA_OVERRIDE_KEY = 'perkuno.ota';

export interface Manifest {
  /** Firmware (usermod) version, UI version and the WLED version it is built on. */
  fw: string;
  ui: string;
  wled: string;
  /** WLED release name the binary is built for; must equal the decoration's `info.release`. */
  release: string;
  /** Product model (fw 0.8.0+): the build carries the LED layout of this model only. */
  model?: string;
  file: string;
  size: number;
  sha256: string;
  date?: string;
  notes?: { lt?: string; en?: string };
}

export type Step = 'download' | 'verify' | 'upload' | 'reboot' | 'done';
export type UpdateErrorCode = 'offline' | 'manifest' | 'download' | 'checksum' | 'rejected' | 'timeout';

export class UpdateError extends Error {
  constructor(
    readonly code: UpdateErrorCode,
    detail = '',
  ) {
    super(detail ? `${code}: ${detail}` : code);
  }
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** "0.5.0" > "0.5.0-rc1" > "0.4.9"; unknown or empty versions compare as oldest. */
export function compareVersions(a: string | undefined, b: string | undefined): number {
  const parse = (v: string | undefined) => {
    const [core = '', pre = ''] = (v ?? '').trim().split('-', 2);
    return { n: core.split('.').map((x) => Number.parseInt(x, 10) || 0), pre };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.n.length, y.n.length); i++) {
    const d = (x.n[i] ?? 0) - (y.n[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1; // a release is newer than its pre-release
  if (!y.pre) return -1;
  return x.pre > y.pre ? 1 : -1;
}

export function isManifest(m: unknown): m is Manifest {
  const o = m as Record<string, unknown> | null;
  return (
    !!o &&
    typeof o.fw === 'string' &&
    typeof o.ui === 'string' &&
    typeof o.release === 'string' &&
    typeof o.file === 'string' &&
    /^[\w.-]+\.bin$/.test(o.file) && // a plain file name next to the manifest, never a URL or a path
    typeof o.size === 'number' &&
    o.size > 100_000 &&
    typeof o.sha256 === 'string' &&
    /^[0-9a-f]{64}$/.test(o.sha256)
  );
}

/** True when the manifest offers something newer than what the decoration runs. */
export function isNewer(m: Manifest, info: WledInfo): boolean {
  const p = info.perkuno;
  if (!p?.fw || m.release !== info.release) return false;
  // a decoration with a model takes only its own model's builds; one without (fw < 0.8.0) any build of its board
  if (p.model?.code && m.model !== p.model.code) return false;
  const fw = compareVersions(m.fw, p.fw);
  return fw > 0 || (fw === 0 && compareVersions(m.ui, p.ui) > 0);
}

export function otaBase(storage?: Pick<Storage, 'getItem'>): string {
  let o: string | null = null;
  try {
    o = storage?.getItem(OTA_OVERRIDE_KEY) ?? null;
  } catch {
    // Storage blocked (private mode): use the public address.
  }
  return o && /^https?:\/\//.test(o) ? o.replace(/\/*$/, '/') : OTA_BASE;
}

/** Update channel: the model (fw 0.8.0+), otherwise the board's WLED release name. */
export function channelName(info: WledInfo): string {
  const code = info.perkuno?.model?.code;
  return code && /^[A-Z0-9-]{2,16}$/.test(code) ? code : String(info.release);
}

/** Reads the manifest for this decoration's board. Returns null when there is nothing newer. */
export async function checkUpdate(info: WledInfo, base: string, f: FetchLike = fetch): Promise<Manifest | null> {
  if (!info.perkuno?.fw || typeof info.release !== 'string') return null; // not a Perkuno firmware
  let r: Response;
  try {
    r = await f(`${base}${channelName(info)}.json`, { cache: 'no-store' });
  } catch (e) {
    throw new UpdateError('offline', String(e));
  }
  if (!r.ok) throw new UpdateError('manifest', `HTTP ${r.status}`);
  let m: unknown;
  try {
    m = await r.json();
  } catch (e) {
    throw new UpdateError('manifest', String(e));
  }
  if (!isManifest(m)) throw new UpdateError('manifest', 'bad format');
  return isNewer(m, info) ? m : null;
}

const K = new Uint32Array(64);
{
  // First 32 bits of the fractional parts of the cube roots of the first 64 primes (FIPS 180-4).
  let n = 0;
  for (let c = 2; n < 64; c++) {
    let prime = true;
    for (let d = 2; d * d <= c; d++) if (c % d === 0) prime = false;
    if (prime) K[n++] = (Math.cbrt(c) * 2 ** 32) >>> 0;
  }
}

/** SHA-256 in plain JS: `crypto.subtle` is unavailable on a page served over http:// by the decoration. */
export function sha256Hex(data: Uint8Array): string {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const len = data.length;
  const padded = new Uint8Array((((len + 8) >> 6) + 1) << 6);
  padded.set(data);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(len / 0x20000000));
  view.setUint32(padded.length - 4, (len << 3) >>> 0);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h[0] += a;
    h[1] += b;
    h[2] += c;
    h[3] += d;
    h[4] += e;
    h[5] += f;
    h[6] += g;
    h[7] += hh;
  }
  return Array.from(h, (x) => x.toString(16).padStart(8, '0')).join('');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface InstallOptions {
  fetch?: FetchLike;
  onStep?: (s: Step) => void;
  /** How long to wait for the decoration to come back with the new version. */
  rebootTimeoutMs?: number;
  /** Replaces the multipart POST to /update (control through the relay). */
  upload?: (bytes: Uint8Array, sha256: string) => Promise<Response>;
  pollMs?: number;
}

/**
 * Downloads, verifies and installs the firmware, then waits until the decoration reports the new version.
 * Nothing is sent to the decoration unless size, SHA-256 and the ESP image header all match the manifest.
 */
export async function installUpdate(deviceBase: string, otaUrl: string, m: Manifest, opts: InstallOptions = {}): Promise<void> {
  const f = opts.fetch ?? fetch;
  const step = opts.onStep ?? (() => {});

  step('download');
  let bytes: Uint8Array;
  try {
    const r = await f(otaUrl + m.file, { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    bytes = new Uint8Array(await r.arrayBuffer());
  } catch (e) {
    throw new UpdateError('download', String(e));
  }

  step('verify');
  await sleep(0); // let the UI show the step before the hash blocks the thread (~0.2 s for 1.4 MB)
  if (bytes.length !== m.size) throw new UpdateError('checksum', `size ${bytes.length} ≠ ${m.size}`);
  if (bytes[0] !== 0xe9) throw new UpdateError('checksum', 'not an ESP32 image');
  if (sha256Hex(bytes) !== m.sha256) throw new UpdateError('checksum', 'sha256');

  step('upload');
  const fd = new FormData();
  fd.append('update', new Blob([bytes as BlobPart], { type: 'application/octet-stream' }), m.file);
  let ok = false;
  let detail = '';
  try {
    const r = opts.upload ? await opts.upload(bytes, m.sha256) : await f(deviceBase + '/update', { method: 'POST', body: fd });
    ok = r.ok;
    if (!ok) detail = `HTTP ${r.status}`;
  } catch (e) {
    // The decoration may drop the connection while it restarts; the version check below decides.
    ok = true;
    detail = String(e);
  }
  if (!ok) throw new UpdateError('rejected', detail);

  step('reboot');
  const until = Date.now() + (opts.rebootTimeoutMs ?? 120_000);
  while (Date.now() < until) {
    await sleep(opts.pollMs ?? 2000);
    try {
      const r = await f(deviceBase + '/json/info', { cache: 'no-store' });
      if (!r.ok) continue;
      const info = (await r.json()) as WledInfo;
      if (info.perkuno?.fw === m.fw && info.perkuno?.ui === m.ui) {
        step('done');
        return;
      }
    } catch {
      // Still restarting.
    }
  }
  throw new UpdateError('timeout', detail);
}
