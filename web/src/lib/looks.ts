import type { Presets } from './wled/types';
import { EFFECTS, SCENES, inSeason, presetList } from './catalog';

/** One selectable look in a list or among the favourites. `key` = p:<preset id> | s:<scene id> | e:<WLED effect name>. */
export interface LookItem {
  key: string;
  name: string;
  icon: string;
  stops: string[];
  note?: 'playlist' | 'music';
  presetId?: number;
  /** Ready scenes: the library group, and whether its holiday/season is today. */
  group?: string;
  today?: boolean;
}

export function sceneItems(effectNames: string[], withSound: boolean, lang: 'lt' | 'en', date = new Date()): LookItem[] {
  const list = SCENES.filter((s) => (withSound || !s.sound) && effectNames.includes(s.fx));
  // the holiday or season of today comes first, then the everyday scenes, then the other holidays
  const rank = (s: (typeof SCENES)[number]) => (inSeason(s, date) ? 0 : s.season ? 2 : 1);
  return list.map((s, i) => ({ s, i })).sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i).map(({ s }) => s).map((s) => ({
    key: `s:${s.id}`,
    name: lang === 'lt' ? s.lt : s.en,
    icon: s.icon,
    stops: s.preview,
    note: s.sound ? 'music' : undefined,
    group: s.group ?? 'cozy',
    today: inSeason(s, date),
  }));
}

export function effectItems(effectNames: string[], withSound: boolean, lang: 'lt' | 'en'): LookItem[] {
  return EFFECTS.filter((e) => (withSound || !e.sound) && effectNames.includes(e.name)).map((e) => ({
    key: `e:${e.name}`,
    name: lang === 'lt' ? e.lt : e.en,
    icon: e.icon,
    stops: [],
    note: e.sound ? 'music' : undefined,
  }));
}

export function presetItems(presets: Presets): LookItem[] {
  return presetList(presets).map((p) => ({
    key: `p:${p.id}`,
    name: p.name,
    icon: 'bookmark',
    stops: p.preview,
    note: p.playlist ? 'playlist' : undefined,
    presetId: p.id,
  }));
}

/** Favourites in the owner's order; keys whose scene, effect or preset no longer exists are skipped. */
export function pickItems(keys: string[], all: LookItem[]): LookItem[] {
  const byKey = new Map(all.map((i) => [i.key, i]));
  return keys.map((k) => byKey.get(k)).filter((i): i is LookItem => !!i);
}

export const gradient = (stops: string[]) =>
  stops.length ? `linear-gradient(135deg, ${(stops.length > 1 ? stops : [stops[0], stops[0]]).join(', ')})` : 'none';
