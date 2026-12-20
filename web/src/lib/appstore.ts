// The phone app (Capacitor shell): which decorations this phone knows and how each one is reached right now.
// At home the app talks to the decoration directly; away it goes through the relay with the token it got at home.
import type { WledInfo } from './wled/types';

export const RELAY = 'https://lights.perkuno.eu';

/** The relay the app uses. Inside the app it is fixed; a browser test may point it at a local relay. */
export function relayOrigin(w: unknown = globalThis): string {
  const x = w as { Capacitor?: Bridge; localStorage?: Storage } | null;
  if (x?.Capacitor?.isNativePlatform?.()) return RELAY;
  try {
    const v = x?.localStorage?.getItem('perkuno.app.relay');
    return v && /^http:\/\/127\.0\.0\.1:\d+$/.test(v) ? v : RELAY;
  } catch {
    return RELAY;
  }
}
const LIST_KEY = 'perkuno.app.devices';
const CURRENT_KEY = 'perkuno.app.current';
export const tokenKey = (id: string) => `perkuno.app.token.${id}`;

export interface Saved {
  /** MAC from /json/info: the same decoration keeps it when its address changes. */
  id: string;
  name: string;
  ip: string;
  /** The owner unlinked all phones in the app: do not link this phone again by itself. */
  noauto?: boolean;
  /** The decoration's id on the relay (learned when it is linked to the account at home). */
  rid?: string;
  /** Room chosen by the owner on this phone (the list is grouped by it). */
  room?: string;
}
export interface Found {
  id: string;
  name: string;
  ip: string;
  /** "Only my account" is on: the decoration answers only after the phone signed in with its key. */
  locked?: boolean;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class AppStore {
  constructor(private store: Store) {}

  list(): Saved[] {
    try {
      const v = JSON.parse(this.store.getItem(LIST_KEY) ?? '[]') as unknown;
      if (!Array.isArray(v)) return [];
      return v.filter((d): d is Saved => !!d && typeof d.id === 'string' && typeof d.ip === 'string' && typeof d.name === 'string');
    } catch {
      return [];
    }
  }

  put(d: Saved): Saved[] {
    const all = this.list();
    const i = all.findIndex((x) => x.id === d.id);
    if (i < 0) all.push(d);
    else all[i] = { ...all[i], ...d };
    this.store.setItem(LIST_KEY, JSON.stringify(all));
    return all;
  }

  patch(id: string, change: Partial<Saved>): void {
    const d = this.list().find((x) => x.id === id);
    if (d) this.put({ ...d, ...change });
  }

  /** Moves a decoration one place up (-1) or down (+1) within its room; the list order is the display order. */
  move(id: string, dir: -1 | 1): Saved[] {
    const all = this.list();
    const i = all.findIndex((x) => x.id === id);
    if (i < 0) return all;
    const room = all[i].room ?? '';
    let j = i + dir;
    while (j >= 0 && j < all.length && (all[j].room ?? '') !== room) j += dir;
    if (j < 0 || j >= all.length) return all;
    [all[i], all[j]] = [all[j], all[i]];
    this.store.setItem(LIST_KEY, JSON.stringify(all));
    return all;
  }

  /** Forgets a decoration on this phone (it is found again by the next search at home). */
  forget(id: string): Saved[] {
    const all = this.list().filter((x) => x.id !== id);
    this.store.setItem(LIST_KEY, JSON.stringify(all));
    if (this.current === id) this.current = null;
    return all;
  }

  get current(): string | null {
    return this.store.getItem(CURRENT_KEY);
  }
  set current(id: string | null) {
    if (id) this.store.setItem(CURRENT_KEY, id);
    else this.store.removeItem(CURRENT_KEY);
  }

  hasToken(id: string): boolean {
    return !!this.store.getItem(tokenKey(id));
  }
  dropToken(id: string): void {
    this.store.removeItem(tokenKey(id));
  }
}

/** An IPv4 address, optionally with a port (tests run mock decorations on ports). */
const isIp = (s: string) => /^(\d{1,3}\.){3}\d{1,3}(:\d{2,5})?$/.test(s);

/** Asks the address who it is. Null when nothing WLED-like answers in time. */
export async function probe(ip: string, f: FetchLike = fetch, timeoutMs = 2500): Promise<Found | null> {
  if (!isIp(ip)) return null;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await f(`http://${ip}/json/info`, { signal: ctl.signal, cache: 'no-store' });
    if (!r.ok) return null;
    const info = (await r.json()) as Partial<WledInfo> & { locked?: boolean };
    if (typeof info.mac !== 'string' || !/^[0-9a-f]{12}$/i.test(info.mac)) return null;
    // a locked decoration tells only its MAC (perkuno_lock.cpp sendLockedInfo)
    if (info.locked === true) return { id: info.mac.toLowerCase(), name: '', ip, locked: true };
    if (typeof info.ver !== 'string') return null;
    return { id: info.mac.toLowerCase(), name: (info.name ?? '').trim() || 'WLED', ip };
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

export type Route = { via: 'home'; ip: string; name: string; locked?: boolean } | { via: 'away' } | { via: 'none' };

/**
 * How to reach a saved decoration now. The address is trusted only if the decoration there has the saved MAC:
 * on another network the same address may belong to someone else's device.
 */
/** `canAway`: the signed-in account has this decoration (control through the relay is possible). */
export async function route(d: Saved, found: Found[], canAway: boolean, f: FetchLike = fetch, timeoutMs = 3500): Promise<Route> {
  const seen = found.find((x) => x.id === d.id);
  const ips = [...new Set([seen?.ip, d.ip].filter((x): x is string => !!x))];
  // both addresses at once (the old one may hang until the timeout), and one more try: right after the phone joins the
  // Wi-Fi the first local request often fails while the network settles
  for (let attempt = 0; attempt < 2; attempt++) {
    const answers = await Promise.all(ips.map((ip) => probe(ip, f, timeoutMs)));
    const i = answers.findIndex((p) => p && p.id === d.id);
    if (i >= 0) {
      const p = answers[i]!;
      return { via: 'home', ip: ips[i], name: p.name || d.name, ...(p.locked ? { locked: true } : {}) };
    }
    if (!ips.length) break;
  }
  return canAway ? { via: 'away' } : { via: 'none' };
}

interface Bridge {
  isNativePlatform?: () => boolean;
  nativePromise?: (plugin: string, method: string, options: unknown) => Promise<unknown>;
}

/** Addresses of WLED devices announced on this Wi-Fi (the shell's LocalDevices plugin). */
export async function scan(w: unknown = globalThis, ms = 2500): Promise<{ ips: string[]; denied: boolean }> {
  const cap = (w as { Capacitor?: Bridge } | null)?.Capacitor;
  if (cap?.isNativePlatform?.() && typeof cap.nativePromise === 'function') {
    try {
      const r = (await cap.nativePromise('LocalDevices', 'scan', { ms })) as { devices?: { ip?: unknown }[]; denied?: unknown } | null;
      const ips = (r?.devices ?? []).map((d) => d.ip).filter((ip): ip is string => typeof ip === 'string' && isIp(ip));
      return { ips: [...new Set(ips)], denied: r?.denied === true };
    } catch {
      return { ips: [], denied: false };
    }
  }
  // Outside the app (tests, development) nothing can browse the network: the addresses come from this browser's storage.
  try {
    const v = JSON.parse((w as { localStorage?: Storage }).localStorage?.getItem('perkuno.app.scan') ?? '[]') as unknown;
    return { ips: Array.isArray(v) ? v.filter((ip): ip is string => typeof ip === 'string' && isIp(ip)) : [], denied: false };
  } catch {
    return { ips: [], denied: false };
  }
}

/** Groups the saved list by room, keeping the list order; rooms in order of first appearance, no room first. */
export function byRoom(list: Saved[]): { room: string; items: Saved[] }[] {
  const out: { room: string; items: Saved[] }[] = [];
  for (const d of list) {
    const room = (d.room ?? '').trim();
    let g = out.find((x) => x.room === room);
    if (!g) out.push((g = { room, items: [] }));
    g.items.push(d);
  }
  return out.sort((a, b) => (a.room === '' ? -1 : b.room === '' ? 1 : 0));
}
