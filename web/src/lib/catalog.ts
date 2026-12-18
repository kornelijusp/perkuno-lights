import type { Presets, RGB, SegPatch, StatePatch, WledState } from './wled/types';
import { mainSegIndex } from './wled/patch';
import { toHex } from './color';

/** Curated effects, matched to the device by WLED effect NAME (IDs may differ between firmware builds). */
export interface EffectDef {
  name: string;
  lt: string;
  en: string;
  sound?: boolean;
}

export const EFFECTS: EffectDef[] = [
  { name: 'Solid', lt: 'Vienspalvė', en: 'Solid' },
  { name: 'Breathe', lt: 'Kvėpavimas', en: 'Breathe' },
  { name: 'Candle Multi', lt: 'Žvakės', en: 'Candles' },
  { name: 'Twinklefox', lt: 'Mirgėjimas', en: 'Twinkle' },
  { name: 'Fairytwinkle', lt: 'Pasakų žiburiai', en: 'Fairy lights' },
  { name: 'Colorwaves', lt: 'Spalvų bangos', en: 'Colour waves' },
  { name: 'Rainbow', lt: 'Vaivorykštė', en: 'Rainbow' },
  { name: 'Aurora', lt: 'Pašvaistė', en: 'Aurora' },
  { name: 'Pacifica', lt: 'Vandenynas', en: 'Ocean' },
  { name: 'Fire 2012', lt: 'Ugnis', en: 'Fire' },
  { name: 'Meteor', lt: 'Meteoras', en: 'Meteor' },
  { name: 'Glitter', lt: 'Blizgesys', en: 'Glitter' },
  { name: 'Fireworks Starburst', lt: 'Fejerverkai', en: 'Fireworks' },
  { name: 'Running', lt: 'Bangelės', en: 'Ripples' },
  { name: 'Gravcenter', lt: 'Muzikos stulpelis', en: 'Music meter', sound: true },
  { name: 'Midnoise', lt: 'Muzikos pulsas', en: 'Music pulse', sound: true },
  { name: 'Ripple Peak', lt: 'Ritmo ratilai', en: 'Beat ripples', sound: true },
  { name: 'DJ Light', lt: 'DJ šviesa', en: 'DJ light', sound: true },
  { name: 'Waterfall', lt: 'Dažnių krioklys', en: 'Waterfall', sound: true },
  { name: 'Puddles', lt: 'Muzikos lašai', en: 'Music drops', sound: true },
];

/** Ready-made looks that need no presets on the device. `preview` = gradient stops for the tile. */
export interface SceneDef {
  id: string;
  lt: string;
  en: string;
  fx: string;
  pal?: string;
  col?: RGB[];
  sx?: number;
  ix?: number;
  sound?: boolean;
  preview: string[];
}

export const SCENES: SceneDef[] = [
  { id: 'warm', lt: 'Šilta šviesa', en: 'Warm light', fx: 'Solid', col: [[255, 150, 60]], preview: ['#ffbe7a', '#ff9440'] },
  { id: 'candles', lt: 'Žvakės', en: 'Candles', fx: 'Candle Multi', pal: 'Default', col: [[255, 120, 20], [0, 0, 0]], sx: 96, ix: 224, preview: ['#c2410c', '#ff8a1f', '#ffc46b'] },
  { id: 'xmas', lt: 'Kalėdos', en: 'Christmas', fx: 'Twinklefox', pal: 'C9', sx: 80, ix: 170, preview: ['#e11d48', '#f59e0b', '#16a34a', '#2563eb'] },
  { id: 'winter', lt: 'Žiemos naktis', en: 'Winter night', fx: 'Fairytwinkle', pal: 'Icefire', col: [[120, 200, 255], [0, 0, 0]], sx: 60, ix: 140, preview: ['#0b1e4d', '#3b82f6', '#a5f3fc'] },
  { id: 'ocean', lt: 'Vandenynas', en: 'Ocean', fx: 'Pacifica', pal: 'Atlantica', sx: 128, ix: 128, preview: ['#03396c', '#0e7490', '#22d3ee'] },
  { id: 'aurora', lt: 'Pašvaistė', en: 'Aurora', fx: 'Aurora', pal: 'Aurora', sx: 24, ix: 128, preview: ['#065f46', '#10b981', '#8b5cf6'] },
  { id: 'fire', lt: 'Židinys', en: 'Fireplace', fx: 'Fire 2012', pal: 'Fire', sx: 64, ix: 160, preview: ['#7f1d1d', '#ea580c', '#facc15'] },
  { id: 'party', lt: 'Vakarėlis', en: 'Party', fx: 'Colorwaves', pal: 'Party', sx: 128, ix: 128, preview: ['#8b5cf6', '#ec4899', '#f97316', '#3b82f6'] },
  { id: 'music', lt: 'Muzika', en: 'Music', fx: 'Gravcenter', pal: 'Rainbow', sx: 128, ix: 128, sound: true, preview: ['#22c55e', '#eab308', '#ef4444'] },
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
    if (!sc.pal && sc.col && toHex(sc.col[0]) !== toHex(s.col[0])) continue;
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
    .filter(({ id, p }) => id > 0 && id < 251 && typeof p.n === 'string' && p.n.trim() !== '' && !AUTOSAVE_NAME.test(p.n.trim()))
    .sort((a, b) => a.id - b.id)
    .map(({ id, p }) => {
      const seg = Array.isArray(p.seg) ? p.seg[0] : p.seg;
      const cols = (seg?.col ?? []).filter((c) => Array.isArray(c) && c.length >= 3 && c[0] + c[1] + c[2] > 0);
      const preview = cols.length ? cols.slice(0, 3).map((c) => toHex(c)) : ['#3a4252', '#59647a'];
      return { id, name: (p.n as string).trim(), preview: preview.length === 1 ? [preview[0], preview[0]] : preview, playlist: !!p.playlist };
    });
}

export function freePresetId(presets: Presets): number {
  for (let i = 1; i < 251; i++) if (!presets[String(i)] || Object.keys(presets[String(i)]).length === 0) return i;
  return -1;
}
