import type { Presets, RGB, SegPatch, StatePatch, WledState } from './wled/types';
import { mainSegIndex } from './wled/patch';
import { toHex } from './color';

/** Curated effects, matched to the device by WLED effect NAME (IDs may differ between firmware builds). */
export interface EffectDef {
  name: string;
  icon: string;
  lt: string;
  en: string;
  sound?: boolean;
}

export const EFFECTS: EffectDef[] = [
  { name: 'Solid', icon: 'sun', lt: 'Vienspalvė', en: 'Solid' },
  { name: 'Breathe', icon: 'pulse', lt: 'Kvėpavimas', en: 'Breathe' },
  { name: 'Candle Multi', icon: 'candle', lt: 'Žvakės', en: 'Candles' },
  { name: 'Twinklefox', icon: 'sparkle', lt: 'Mirgėjimas', en: 'Twinkle' },
  { name: 'Fairytwinkle', icon: 'star', lt: 'Pasakų žiburiai', en: 'Fairy lights' },
  { name: 'Colorwaves', icon: 'wave', lt: 'Spalvų bangos', en: 'Colour waves' },
  { name: 'Rainbow', icon: 'rainbow', lt: 'Vaivorykštė', en: 'Rainbow' },
  { name: 'Aurora', icon: 'aurora', lt: 'Pašvaistė', en: 'Aurora' },
  { name: 'Pacifica', icon: 'wave', lt: 'Vandenynas', en: 'Ocean' },
  { name: 'Fire 2012', icon: 'flame', lt: 'Ugnis', en: 'Fire' },
  { name: 'Meteor', icon: 'meteor', lt: 'Meteoras', en: 'Meteor' },
  { name: 'Glitter', icon: 'sparkle', lt: 'Blizgesys', en: 'Glitter' },
  { name: 'Fireworks Starburst', icon: 'bolt', lt: 'Fejerverkai', en: 'Fireworks' },
  { name: 'Running', icon: 'wave', lt: 'Bangelės', en: 'Ripples' },
  { name: 'Gravcenter', icon: 'music', lt: 'Muzikos stulpelis', en: 'Music meter', sound: true },
  { name: 'Midnoise', icon: 'music', lt: 'Muzikos pulsas', en: 'Music pulse', sound: true },
  { name: 'Ripple Peak', icon: 'music', lt: 'Ritmo ratilai', en: 'Beat ripples', sound: true },
  { name: 'DJ Light', icon: 'music', lt: 'DJ šviesa', en: 'DJ light', sound: true },
  { name: 'Waterfall', icon: 'music', lt: 'Dažnių krioklys', en: 'Waterfall', sound: true },
  { name: 'Puddles', icon: 'music', lt: 'Muzikos lašai', en: 'Music drops', sound: true },
];

/** Ready-made looks that need no presets on the device. `preview` = gradient stops for the tile. */
export interface SceneDef {
  id: string;
  icon: string;
  lt: string;
  en: string;
  fx: string;
  pal?: string;
  col?: RGB[];
  sx?: number;
  ix?: number;
  sound?: boolean;
  preview: string[];
  /** Holiday or season: shown first between these dates (MMDD, inclusive; start > end wraps over New Year). */
  season?: [number, number];
  /** Library group (the scenes list is folded by these). */
  group?: SceneGroup;
}

export type SceneGroup = 'cozy' | 'calm' | 'nature' | 'holiday' | 'season' | 'party' | 'color' | 'music';
export const SCENE_GROUPS: { id: SceneGroup; icon: string }[] = [
  { id: 'cozy', icon: 'candle' },
  { id: 'calm', icon: 'moon' },
  { id: 'nature', icon: 'leaf' },
  { id: 'holiday', icon: 'star' },
  { id: 'season', icon: 'snow' },
  { id: 'party', icon: 'sparkle' },
  { id: 'color', icon: 'drop' },
  { id: 'music', icon: 'music' },
];

export const SCENES: SceneDef[] = [
  // cozy
  { id: 'candles', group: 'cozy', icon: 'candle', lt: 'Žvakės', en: 'Candles', fx: 'Candle Multi', pal: 'Default', col: [[255, 120, 20], [0, 0, 0]], sx: 96, ix: 224, preview: ['#c2410c', '#ff8a1f', '#ffc46b'] },
  { id: 'warm', group: 'cozy', icon: 'sun', lt: 'Šilta šviesa', en: 'Warm light', fx: 'Solid', col: [[255, 150, 60]], preview: ['#ffbe7a', '#ff9440'] },
  { id: 'fire', group: 'cozy', icon: 'flame', lt: 'Židinys', en: 'Fireplace', fx: 'Fire 2012', pal: 'Fire', sx: 64, ix: 160, preview: ['#7f1d1d', '#ea580c', '#facc15'] },
  { id: 'candle1', group: 'cozy', icon: 'candle', lt: 'Viena žvakė', en: 'One candle', fx: 'Candle', col: [[255, 110, 15], [0, 0, 0]], sx: 96, ix: 200, preview: ['#9a3412', '#fb923c'] },
  { id: 'embers', group: 'cozy', icon: 'flame', lt: 'Žarijos', en: 'Embers', fx: 'Fire Flicker', col: [[255, 60, 0], [0, 0, 0]], sx: 60, ix: 180, preview: ['#450a0a', '#dc2626', '#f97316'] },
  { id: 'lantern', group: 'cozy', icon: 'sun', lt: 'Žibintas', en: 'Lantern', fx: 'Breathe', col: [[255, 140, 40], [40, 10, 0]], sx: 40, preview: ['#7c2d12', '#fdba74'] },
  { id: 'reading', group: 'cozy', icon: 'bookmark', lt: 'Skaitymui', en: 'Reading', fx: 'Solid', col: [[255, 214, 170]], preview: ['#fff1dc', '#ffd6aa'] },
  { id: 'amber', group: 'cozy', icon: 'drop', lt: 'Gintaras', en: 'Amber', fx: 'Solid', col: [[255, 120, 0]], preview: ['#b45309', '#f59e0b'] },
  // calm and sleep
  { id: 'night', group: 'calm', icon: 'moon', lt: 'Naktinė šviesa', en: 'Night light', fx: 'Solid', col: [[255, 70, 10]], preview: ['#7c2d12', '#c2410c'] },
  { id: 'breathe', group: 'calm', icon: 'pulse', lt: 'Ramus kvėpavimas', en: 'Calm breath', fx: 'Breathe', col: [[110, 140, 255], [0, 0, 20]], sx: 30, preview: ['#1e1b4b', '#818cf8'] },
  { id: 'lullaby', group: 'calm', icon: 'star', lt: 'Lopšinė', en: 'Lullaby', fx: 'Fade', col: [[255, 120, 160], [70, 40, 170]], sx: 20, preview: ['#f9a8d4', '#6d28d9'] },
  { id: 'lake', group: 'calm', icon: 'wave', lt: 'Ežeras', en: 'Lake', fx: 'Lake', pal: 'Ocean', sx: 40, preview: ['#0c4a6e', '#0284c7', '#7dd3fc'] },
  { id: 'stars', group: 'calm', icon: 'star', lt: 'Žvaigždėtas dangus', en: 'Starry sky', fx: 'Twinkle', col: [[200, 220, 255], [0, 0, 15]], sx: 50, ix: 90, preview: ['#020617', '#1e3a8a', '#e0f2fe'] },
  { id: 'dusk', group: 'calm', icon: 'moon', lt: 'Prieblanda', en: 'Dusk', fx: 'Colorwaves', pal: 'Sunset 2', sx: 25, ix: 100, preview: ['#312e81', '#be185d', '#fb923c'] },
  // nature
  { id: 'ocean', group: 'nature', icon: 'wave', lt: 'Vandenynas', en: 'Ocean', fx: 'Pacifica', pal: 'Atlantica', sx: 128, ix: 128, preview: ['#03396c', '#0e7490', '#22d3ee'] },
  { id: 'aurora', group: 'nature', icon: 'aurora', lt: 'Pašvaistė', en: 'Aurora', fx: 'Aurora', pal: 'Aurora', sx: 24, ix: 128, preview: ['#065f46', '#10b981', '#8b5cf6'] },
  { id: 'forest', group: 'nature', icon: 'tree', lt: 'Miškas', en: 'Forest', fx: 'Colorwaves', pal: 'Forest', sx: 40, ix: 128, preview: ['#14532d', '#4d7c0f', '#bef264'] },
  { id: 'meadow', group: 'nature', icon: 'flower', lt: 'Pieva', en: 'Meadow', fx: 'Fairytwinkle', pal: 'Rivendell', sx: 60, ix: 140, preview: ['#365314', '#84cc16', '#fde047'] },
  { id: 'rain', group: 'nature', icon: 'drop', lt: 'Lietus', en: 'Rain', fx: 'Rain', pal: 'Ocean', sx: 100, ix: 120, preview: ['#0f172a', '#1d4ed8', '#93c5fd'] },
  { id: 'storm', group: 'nature', icon: 'bolt', lt: 'Perkūnija', en: 'Thunderstorm', fx: 'Lightning', col: [[230, 235, 255], [0, 0, 10]], sx: 120, ix: 100, preview: ['#0f172a', '#e0e7ff'] },
  { id: 'lava', group: 'nature', icon: 'flame', lt: 'Lava', en: 'Lava', fx: 'Noise Pal', pal: 'Lava', sx: 30, ix: 128, preview: ['#1c1917', '#b91c1c', '#f59e0b'] },
  { id: 'sunset', group: 'nature', icon: 'sun', lt: 'Saulėlydis', en: 'Sunset', fx: 'Gradient', pal: 'Sunset', sx: 30, ix: 128, preview: ['#4b2a6b', '#d94a3d', '#f0a868'] },
  // holidays (shown first in their time of year)
  { id: 'xmas', group: 'holiday', icon: 'tree', lt: 'Kalėdos', en: 'Christmas', fx: 'Twinklefox', pal: 'C9', sx: 80, ix: 170, season: [1201, 1225], preview: ['#e11d48', '#f59e0b', '#16a34a', '#2563eb'] },
  { id: 'xmastree', group: 'holiday', icon: 'tree', lt: 'Kalėdų eglutė', en: 'Christmas tree', fx: 'Twinkle', pal: '* Colors Only', col: [[220, 20, 30], [0, 140, 40], [255, 200, 80]], sx: 70, ix: 150, season: [1201, 1225], preview: ['#dc2626', '#15803d', '#fbbf24'] },
  { id: 'garland', group: 'holiday', icon: 'sparkle', lt: 'Šilta girlianda', en: 'Warm garland', fx: 'Fairy', col: [[255, 160, 50], [0, 0, 0]], sx: 60, ix: 128, season: [1201, 106], preview: ['#78350f', '#fbbf24', '#fef3c7'] },
  { id: 'newyear', group: 'holiday', icon: 'bolt', lt: 'Naujieji metai', en: 'New Year', fx: 'Fireworks Starburst', pal: 'Party', sx: 120, ix: 160, season: [1226, 106], preview: ['#facc15', '#ec4899', '#3b82f6', '#f8fafc'] },
  { id: 'lithuania', group: 'holiday', icon: 'flag', lt: 'Lietuvos šventė', en: 'Lithuania', fx: 'Running', pal: '* Colors Only', col: [[253, 185, 19], [0, 106, 68], [193, 39, 45]], sx: 40, ix: 128, season: [214, 312], preview: ['#fdb913', '#006a44', '#c1272d'] },
  { id: 'valentine', group: 'holiday', icon: 'heart', lt: 'Valentino diena', en: "Valentine's Day", fx: 'Twinklefox', pal: 'Pink Candy', sx: 70, ix: 150, season: [207, 214], preview: ['#be123c', '#f472b6', '#fecdd3'] },
  { id: 'easter', group: 'holiday', icon: 'egg', lt: 'Velykos', en: 'Easter', fx: 'Fairytwinkle', pal: 'Pastel', sx: 70, ix: 150, season: [320, 425], preview: ['#fde68a', '#a7f3d0', '#c4b5fd', '#fbcfe8'] },
  { id: 'midsummer', group: 'holiday', icon: 'flame', lt: 'Joninės', en: 'Midsummer', fx: 'Fire 2012', pal: 'Lava', sx: 80, ix: 180, season: [618, 625], preview: ['#7f1d1d', '#f97316', '#fde047'] },
  { id: 'halloween', group: 'holiday', icon: 'moon', lt: 'Helovinas', en: 'Halloween', fx: 'Twinklefox', pal: '* Colors Only', col: [[255, 90, 0], [110, 0, 200], [255, 150, 0]], sx: 90, ix: 170, season: [1020, 1101], preview: ['#ff5a00', '#6e00c8', '#ff9600'] },
  { id: 'birthday', group: 'holiday', icon: 'sparkle', lt: 'Gimtadienis', en: 'Birthday', fx: 'Fireworks', pal: 'Party', sx: 128, ix: 128, preview: ['#f472b6', '#facc15', '#60a5fa'] },
  // seasons
  { id: 'winter', group: 'season', icon: 'snow', lt: 'Žiemos naktis', en: 'Winter night', fx: 'Fairytwinkle', pal: 'Icefire', col: [[120, 200, 255], [0, 0, 0]], sx: 60, ix: 140, season: [1201, 228], preview: ['#0b1e4d', '#3b82f6', '#a5f3fc'] },
  { id: 'snowfall', group: 'season', icon: 'snow', lt: 'Snaigės', en: 'Snowflakes', fx: 'Twinkleup', col: [[220, 235, 255], [0, 20, 60]], sx: 50, ix: 120, season: [1201, 228], preview: ['#0c1a3d', '#bfdbfe', '#ffffff'] },
  { id: 'spring', group: 'season', icon: 'flower', lt: 'Pavasaris', en: 'Spring', fx: 'Colorwaves', pal: 'Sakura', sx: 60, ix: 128, season: [301, 531], preview: ['#fbcfe8', '#f9a8d4', '#bef264'] },
  { id: 'summer', group: 'season', icon: 'sun', lt: 'Vasaros vakaras', en: 'Summer evening', fx: 'Colorwaves', pal: 'Sunset', sx: 50, ix: 128, season: [601, 831], preview: ['#4b2a6b', '#d94a3d', '#f0a868'] },
  { id: 'autumn', group: 'season', icon: 'leaf', lt: 'Ruduo', en: 'Autumn', fx: 'Colorwaves', pal: 'Autumn', sx: 50, ix: 128, season: [901, 1130], preview: ['#7c2d12', '#d97706', '#facc15'] },
  // party
  { id: 'party', group: 'party', icon: 'sparkle', lt: 'Vakarėlis', en: 'Party', fx: 'Colorwaves', pal: 'Party', sx: 128, ix: 128, preview: ['#8b5cf6', '#ec4899', '#f97316', '#3b82f6'] },
  { id: 'rainbow', group: 'party', icon: 'rainbow', lt: 'Vaivorykštė', en: 'Rainbow', fx: 'Rainbow', pal: 'Default', sx: 100, ix: 128, preview: ['#ef4444', '#eab308', '#22c55e', '#3b82f6', '#a855f7'] },
  { id: 'disco', group: 'party', icon: 'bolt', lt: 'Diskoteka', en: 'Disco', fx: 'Chase Rainbow', pal: 'Default', sx: 180, ix: 128, preview: ['#f43f5e', '#22d3ee', '#a3e635'] },
  { id: 'neon', group: 'party', icon: 'sparkle', lt: 'Neonas', en: 'Neon', fx: 'Sinelon Dual', pal: 'Magenta', sx: 150, ix: 128, preview: ['#c026d3', '#22d3ee'] },
  { id: 'pulse', group: 'party', icon: 'heart', lt: 'Širdies plakimas', en: 'Heartbeat', fx: 'Heartbeat', col: [[255, 20, 40], [0, 0, 0]], sx: 120, ix: 128, preview: ['#450a0a', '#ef4444'] },
  { id: 'confetti', group: 'party', icon: 'star', lt: 'Konfeti', en: 'Confetti', fx: 'Colortwinkles', pal: 'Party', sx: 140, ix: 160, preview: ['#fb7185', '#fde047', '#4ade80', '#60a5fa'] },
  // single colours
  { id: 'red', group: 'color', icon: 'drop', lt: 'Raudona', en: 'Red', fx: 'Solid', col: [[255, 0, 0]], preview: ['#dc2626', '#ef4444'] },
  { id: 'green', group: 'color', icon: 'drop', lt: 'Žalia', en: 'Green', fx: 'Solid', col: [[0, 255, 40]], preview: ['#16a34a', '#4ade80'] },
  { id: 'blue', group: 'color', icon: 'drop', lt: 'Mėlyna', en: 'Blue', fx: 'Solid', col: [[0, 60, 255]], preview: ['#1d4ed8', '#3b82f6'] },
  { id: 'violet', group: 'color', icon: 'drop', lt: 'Violetinė', en: 'Violet', fx: 'Solid', col: [[140, 0, 255]], preview: ['#6d28d9', '#a78bfa'] },
  { id: 'pink', group: 'color', icon: 'drop', lt: 'Rožinė', en: 'Pink', fx: 'Solid', col: [[255, 40, 150]], preview: ['#db2777', '#f9a8d4'] },
  { id: 'cool', group: 'color', icon: 'drop', lt: 'Šalta balta', en: 'Cool white', fx: 'Solid', col: [[210, 230, 255]], preview: ['#e0f2fe', '#ffffff'] },
  // music (only with a microphone)
  { id: 'music', group: 'music', icon: 'music', lt: 'Muzika', en: 'Music', fx: 'Gravcenter', pal: 'Rainbow', sx: 128, ix: 128, sound: true, preview: ['#22c55e', '#eab308', '#ef4444'] },
  { id: 'musicdrops', group: 'music', icon: 'music', lt: 'Muzikos lašai', en: 'Music drops', fx: 'Puddles', pal: 'Party', sx: 128, ix: 128, sound: true, preview: ['#8b5cf6', '#ec4899', '#22d3ee'] },
];

export interface FxMeta {
  usesColor: boolean;
  usesPalette: boolean;
  hasSpeed: boolean;
}

/** Reads WLED /json/fxdata entries ("sliders;colors;palette;flags;defaults"), same rules as WLED index.js. */
export function parseFxData(data: string | undefined, fxId: number): FxMeta {
  if (!data) {
    // No metadata: WLED shows every control. Solid (id 0) only paints colour 1.
    return { usesColor: true, usesPalette: fxId !== 0, hasSpeed: fxId !== 0 };
  }
  const [sliders = '', colors = '', palette = ''] = data.split(';');
  return {
    usesColor: colors.split(',').some((c) => c !== ''),
    usesPalette: palette !== '' && Number.isNaN(Number(palette)),
    hasSpeed: (sliders.split(',')[0] ?? '') !== '',
  };
}

export interface ResolvedEffect {
  def: EffectDef;
  id: number;
}

export function resolveEffects(effectNames: string[], withSound: boolean): ResolvedEffect[] {
  return EFFECTS.filter((d) => withSound || !d.sound)
    .map((def) => ({ def, id: effectNames.indexOf(def.name) }))
    .filter((e) => e.id >= 0);
}

/** Is `date` inside a scene's season (MMDD range, may wrap over New Year)? */
export function inSeason(sc: SceneDef, date = new Date()): boolean {
  if (!sc.season) return false;
  const d = (date.getMonth() + 1) * 100 + date.getDate();
  const [a, b] = sc.season;
  return a <= b ? d >= a && d <= b : d >= a || d <= b;
}

export function scenePatch(scene: SceneDef, effectNames: string[], palettes: string[]): StatePatch | null {
  const fx = effectNames.indexOf(scene.fx);
  if (fx < 0) return null;
  const seg: SegPatch = { fx, fxdef: true };
  if (scene.pal !== undefined) {
    const pal = palettes.indexOf(scene.pal);
    if (pal >= 0) seg.pal = pal;
  }
  if (scene.sx !== undefined) seg.sx = scene.sx;
  if (scene.ix !== undefined) seg.ix = scene.ix;
  if (scene.col) seg.col = scene.col;
  return { on: true, seg };
}

/** Which ready-made scene the main segment currently shows (fx + palette, and colour for single-colour scenes). */
export function activeSceneId(state: WledState, effectNames: string[], palettes: string[]): string | null {
  const s = state.seg[mainSegIndex(state)];
  if (!s) return null;
  for (const sc of SCENES) {
    if (effectNames.indexOf(sc.fx) !== s.fx) continue;
    if (sc.pal !== undefined && palettes.indexOf(sc.pal) !== s.pal) continue;
    if ((!sc.pal || sc.pal.startsWith('*')) && sc.col && toHex(sc.col[0]) !== toHex(s.col[0])) continue;
    return sc.id;
  }
  return null;
}

/** Colour pick in plain words: "make it this colour", whatever the current effect does with colours. */
export function colorPatch(rgb: RGB, fxId: number, meta: FxMeta, palettes: string[]): StatePatch {
  const seg: SegPatch = { col: [rgb] };
  const colorPal = palettes.indexOf('* Color 1');
  if (!meta.usesColor && !meta.usesPalette) seg.fx = 0;
  else if (meta.usesPalette && colorPal >= 0 && fxId !== 0) seg.pal = colorPal;
  return { on: true, seg };
}

/** True when the strip really shows colour 1 (so a swatch tick is honest): colour effect without an own palette. */
export function colorVisible(fxId: number, pal: number, meta: FxMeta, palettes: string[]): boolean {
  if (!meta.usesColor) return false;
  if (!meta.usesPalette || fxId === 0) return true;
  return (palettes[pal] ?? '').startsWith('* Color');
}

const FALLBACK_STOPS = ['#ffb45a', '#ff7a59'];

/** Name and gradient stops of what the decoration shows now: own preset > ready scene > effect colour. */
export function currentLook(
  state: WledState,
  effectNames: string[],
  palettes: string[],
  presets: Presets,
  fxdata: string[],
  lang: 'lt' | 'en',
): { name: string; stops: string[]; known: boolean } {
  if (state.ps > 0) {
    const p = presetList(presets).find((x) => x.id === state.ps);
    if (p) return { name: p.name, stops: p.preview, known: true };
  }
  const sc = SCENES.find((s) => s.id === activeSceneId(state, effectNames, palettes));
  if (sc) return { name: lang === 'lt' ? sc.lt : sc.en, stops: sc.preview, known: true };
  const seg = state.seg[mainSegIndex(state)];
  const fxName = seg ? effectNames[seg.fx] : undefined;
  const def = EFFECTS.find((e) => e.name === fxName);
  const name = def ? (lang === 'lt' ? def.lt : def.en) : (fxName ?? '');
  if (seg && colorVisible(seg.fx, seg.pal, parseFxData(fxdata[seg.fx], seg.fx), palettes) && seg.col[0]) {
    const c0 = toHex(seg.col[0]);
    return { name, stops: [c0, c0], known: !!name };
  }
  return { name, stops: FALLBACK_STOPS, known: !!name };
}

export interface PresetItem {
  id: number;
  name: string;
  preview: string[];
  playlist: boolean;
}

/** WLED usermod_v2_auto_save writes technical presets named "~ MM-DD HH:MM:SS ~" (IDs 100–250). */
export const AUTOSAVE_NAME = /^~ \d{2}-\d{2} \d{2}:\d{2}:\d{2} ~$/;

export function presetList(presets: Presets): PresetItem[] {
  return Object.entries(presets)
    .map(([k, p]) => ({ id: Number(k), p }))
    .filter(({ id, p }) => id > 0 && id < 240 && typeof p.n === 'string' && p.n.trim() !== '' && !AUTOSAVE_NAME.test(p.n.trim()))
    .sort((a, b) => a.id - b.id)
    .map(({ id, p }) => {
      const seg = Array.isArray(p.seg) ? p.seg[0] : p.seg;
      const cols = (seg?.col ?? []).filter((c) => Array.isArray(c) && c.length >= 3 && c[0] + c[1] + c[2] > 0);
      const preview = cols.length ? cols.slice(0, 3).map((c) => toHex(c)) : ['#3a4252', '#59647a'];
      return { id, name: (p.n as string).trim(), preview: preview.length === 1 ? [preview[0], preview[0]] : preview, playlist: !!p.playlist };
    });
}

export function freePresetId(presets: Presets): number {
  // 240–249 belong to the schedule, 250 to the last state (firmware)
  for (let i = 1; i < 240; i++) if (!presets[String(i)] || Object.keys(presets[String(i)]).length === 0) return i;
  return -1;
}

/** Palettes offered on the tuning screen, matched by WLED palette NAME. */
export interface PaletteDef {
  name: string;
  lt: string;
  en: string;
  stops: string[];
}

export const PALETTES: PaletteDef[] = [
  { name: 'Default', lt: 'Efekto', en: 'Effect', stops: ['#8b867c', '#d8d2c6'] },
  { name: '* Color 1', lt: 'Mano spalva', en: 'My colour', stops: [] },
  { name: 'Fire', lt: 'Ugnis', en: 'Fire', stops: ['#7f1d1d', '#ea580c', '#facc15'] },
  { name: 'Sunset', lt: 'Saulėlydis', en: 'Sunset', stops: ['#4b2a6b', '#d94a3d', '#f0a868'] },
  { name: 'Forest', lt: 'Miškas', en: 'Forest', stops: ['#1f4a33', '#4e9a62', '#c8dc9a'] },
  { name: 'Icefire', lt: 'Ledas', en: 'Ice', stops: ['#0b1e4d', '#3b82f6', '#e6f2f8'] },
  { name: 'Ocean', lt: 'Jūra', en: 'Sea', stops: ['#0b2a5b', '#1c7aa6', '#9be0e6'] },
  { name: 'Aurora', lt: 'Pašvaistė', en: 'Aurora', stops: ['#065f46', '#10b981', '#8b5cf6'] },
  { name: 'Party', lt: 'Vakarėlis', en: 'Party', stops: ['#8b5cf6', '#ec4899', '#f97316'] },
  { name: 'C9', lt: 'Kalėdos', en: 'Christmas', stops: ['#e11d48', '#f59e0b', '#16a34a', '#2563eb'] },
  { name: 'Rainbow', lt: 'Vaivorykštė', en: 'Rainbow', stops: ['#ef4444', '#eab308', '#22c55e', '#3b82f6', '#a855f7'] },
  { name: 'Sakura', lt: 'Sakura', en: 'Sakura', stops: ['#7a2e4d', '#e59ab5', '#fbe4ec'] },
];

export type SliderKey = 'sx' | 'ix' | 'c1' | 'c2' | 'c3';
export interface FxControls {
  sliders: { key: SliderKey; label: string; max: number }[];
  /** Which of the three colour slots the effect paints with. */
  colors: boolean[];
  usesPalette: boolean;
}

const SLIDER_KEYS: SliderKey[] = ['sx', 'ix', 'c1', 'c2', 'c3'];
const SLIDER_DEFAULT = ['Effect speed', 'Effect intensity', 'Custom 1', 'Custom 2', 'Custom 3'];

/** Controls an effect really uses, from WLED /json/fxdata ("sliders;colors;palette;flags;defaults"; "!" = default label). */
export function fxControls(data: string | undefined, fxId: number): FxControls {
  if (!data) {
    const on = fxId !== 0;
    return {
      sliders: on ? [{ key: 'sx', label: SLIDER_DEFAULT[0], max: 255 }, { key: 'ix', label: SLIDER_DEFAULT[1], max: 255 }] : [],
      colors: [true, on, on],
      usesPalette: on,
    };
  }
  const [sl = '', col = '', pal = ''] = data.split(';');
  const names = sl.split(',');
  const sliders = SLIDER_KEYS.map((key, i) => ({ key, raw: (names[i] ?? '').trim(), i }))
    .filter((x) => x.raw !== '')
    .map((x) => ({ key: x.key, label: x.raw === '!' ? SLIDER_DEFAULT[x.i] : x.raw, max: x.key === 'c3' ? 31 : 255 }));
  const cols = col.split(',');
  return {
    sliders,
    colors: [0, 1, 2].map((i) => (cols[i] ?? '').trim() !== ''),
    usesPalette: pal !== '' && Number.isNaN(Number(pal)),
  };
}

/** The effect's own default values from fxdata, used by "Reset" (WLED applies fxdef only when the effect changes). */
export function fxDefaults(data: string | undefined): SegPatch {
  const out: SegPatch = { sx: 128, ix: 128, pal: 0, c1: 128, c2: 128, c3: 16 };
  for (const kv of (data?.split(';')[4] ?? '').split(',')) {
    const [k, v] = kv.split('=');
    if ((k === 'sx' || k === 'ix' || k === 'pal' || k === 'c1' || k === 'c2' || k === 'c3') && v !== undefined && !Number.isNaN(Number(v))) out[k] = Number(v);
  }
  return out;
}

const SLIDER_LT: Record<string, string> = {
  'Effect speed': 'Greitis', Speed: 'Greitis', 'Effect intensity': 'Stiprumas', Intensity: 'Stiprumas', 'Fade rate': 'Gesimas',
  'Fade speed': 'Gesimas', Cooling: 'Vėsimas', Spark: 'Kibirkštys', 'Spark rate': 'Kibirkštys', Trail: 'Uodega', 'Trail length': 'Uodega',
  Width: 'Plotis', Size: 'Dydis', Blur: 'Suliejimas', Saturation: 'Sodrumas', 'Twinkle rate': 'Mirgėjimas', Hue: 'Atspalvis',
  Scale: 'Mastelis', Brightness: 'Ryškumas', Boost: 'Stiprinimas', Fade: 'Gesimas', Frequency: 'Dažnis', Chance: 'Tikimybė',
  Gravity: 'Trauka', Angle: 'Kampas', 'Wave width': 'Bangos plotis', 'Color mix': 'Spalvų maišymas', Density: 'Tankis',
  'Custom 1': 'Papildomas 1', 'Custom 2': 'Papildomas 2', 'Custom 3': 'Papildomas 3',
};
const SLIDER_EN: Record<string, string> = { 'Effect speed': 'Speed', 'Effect intensity': 'Intensity' };

export function sliderLabel(label: string, lang: 'lt' | 'en'): string {
  return (lang === 'lt' ? SLIDER_LT[label] : SLIDER_EN[label]) ?? label;
}

/** Key of what the decoration shows now, shared by favourites and lists: p:<preset id> | s:<scene id> | e:<WLED effect name>. */
export function lookKey(state: WledState, effectNames: string[], palettes: string[], presets: Presets = {}): string {
  // Only the owner's own scenes count: after a power cut WLED reports the hidden "last state" preset as active.
  if (state.ps > 0 && presetList(presets).some((p) => p.id === state.ps)) return `p:${state.ps}`;
  const sc = activeSceneId(state, effectNames, palettes);
  if (sc) return `s:${sc}`;
  const seg = state.seg[mainSegIndex(state)];
  return `e:${seg ? (effectNames[seg.fx] ?? '') : ''}`;
}

export const DEFAULT_FAVS = ['s:candles', 's:warm', 's:ocean'];
