// The names and controls of WLED's effects and palettes change only with the firmware, but they are three quarters of what
// opening a decoration downloads. They are remembered on the phone, keyed by everything that identifies the build.
import type { WledInfo } from './wled/types';

const KEY = 'perkuno.lists';
const KEEP = 3; // decorations with different firmware

export interface Lists {
  key: string;
  effects: string[];
  palettes: string[];
  fxdata: string[];
}
type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function listsKey(info: WledInfo): string {
  return [info.ver, info.vid, info.release, info.perkuno?.fw, info.fxcount, info.palcount].map((x) => x ?? '').join('|');
}

const strings = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string');

export function readLists(store: Store | undefined): Lists[] {
  try {
    const v = JSON.parse(store?.getItem(KEY) ?? '[]') as Lists[];
    return Array.isArray(v) ? v.filter((l) => !!l && typeof l.key === 'string' && strings(l.effects) && strings(l.palettes) && strings(l.fxdata)) : [];
  } catch {
    return [];
  }
}

/** Remembers complete lists only: a busy controller sometimes sends a shortened one. */
export function writeLists(store: Store | undefined, l: Lists, info: WledInfo): boolean {
  const whole = strings(l.effects) && strings(l.palettes) && strings(l.fxdata) && l.fxdata.length === l.effects.length;
  if (!whole || (typeof info.fxcount === 'number' && info.fxcount !== l.effects.length)) return false;
  try {
    store?.setItem(KEY, JSON.stringify([l, ...readLists(store).filter((x) => x.key !== l.key)].slice(0, KEEP)));
    return true;
  } catch {
    return false; // storage full or blocked: simply downloaded again next time
  }
}

export function localStore(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined; // blocked in private mode
  }
}
