import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  EFFECTS,
  SCENES,
  activeSceneId,
  colorPatch,
  colorVisible,
  currentLook,
  freePresetId,
  parseFxData,
  presetList,
  resolveEffects,
  scenePatch,
  inSeason,
  SCENE_GROUPS,
} from './catalog';
import { sceneItems } from './looks';
import { applyPatch } from './wled/patch';
import type { WledState } from './wled/types';

// Real lists extracted from WLED v16.0.1 sources (tools/wled-16.0.1.json).
const wled = JSON.parse(readFileSync(new URL('../../tools/wled-16.0.1.json', import.meta.url), 'utf8')) as {
  effects: string[];
  fxdata: string[];
  palettes: string[];
};

const baseState = (): WledState => ({
  on: true,
  bri: 128,
  ps: -1,
  pl: -1,
  mainseg: 0,
  nl: { on: false, dur: 60, mode: 1, tbri: 0, rem: -1 },
  seg: [{ id: 0, start: 0, stop: 60, on: true, bri: 255, col: [[255, 150, 60], [0, 0, 0], [0, 0, 0]], fx: 0, sx: 128, ix: 128, pal: 0, sel: true }],
});

describe('curated catalogue vs WLED 16.0.1', () => {
  it('every curated effect and scene exists in the firmware lists', () => {
    const missingFx = EFFECTS.filter((e) => !wled.effects.includes(e.name)).map((e) => e.name);
    const missingScene = SCENES.filter((s) => !wled.effects.includes(s.fx) || (s.pal && !wled.palettes.includes(s.pal)));
    expect(missingFx).toEqual([]);
    expect(missingScene.map((s) => s.id)).toEqual([]);
  });

  it('sound effects are really audio-reactive (fxdata flag v or f)', () => {
    for (const e of EFFECTS.filter((x) => x.sound)) {
      const flags = (wled.fxdata[wled.effects.indexOf(e.name)].split(';')[3] ?? '').toString();
      expect(flags, e.name).toMatch(/[vf]/);
    }
    for (const e of EFFECTS.filter((x) => !x.sound)) {
      const flags = (wled.fxdata[wled.effects.indexOf(e.name)]?.split(';')[3] ?? '').toString();
      expect(flags, e.name).not.toMatch(/[vf]/);
    }
  });

  it('hides sound effects on devices without a microphone and drops unknown names', () => {
    expect(resolveEffects(wled.effects, false).some((e) => e.def.sound)).toBe(false);
    expect(resolveEffects(wled.effects, true).length).toBe(EFFECTS.length);
    expect(resolveEffects(['Solid', 'Breathe'], true).map((e) => e.id)).toEqual([0, 1]);
  });
});

describe('fxdata parsing (same rules as WLED index.js)', () => {
  it('Solid: colour only', () => {
    expect(parseFxData(wled.fxdata[0], 0)).toEqual({ usesColor: true, usesPalette: false, hasSpeed: false });
  });
  it('Pacifica: palette only', () => {
    const id = wled.effects.indexOf('Pacifica');
    expect(parseFxData(wled.fxdata[id], id)).toMatchObject({ usesColor: false, usesPalette: true, hasSpeed: true });
  });
  it('Breathe: colours and palette', () => {
    const id = wled.effects.indexOf('Breathe');
    expect(parseFxData(wled.fxdata[id], id)).toMatchObject({ usesColor: true, usesPalette: true });
  });
});

describe('scene and colour patches', () => {
  it('scene patch resolves ids by name and asks WLED for effect defaults', () => {
    const fire = SCENES.find((s) => s.id === 'fire')!;
    expect(scenePatch(fire, wled.effects, wled.palettes)).toEqual({
      on: true,
      seg: { fx: wled.effects.indexOf('Fire 2012'), fxdef: true, pal: wled.palettes.indexOf('Fire'), sx: 64, ix: 160 },
    });
    expect(scenePatch(fire, ['Solid'], wled.palettes)).toBeNull();
  });

  it('applied scene is recognised as active', () => {
    for (const sc of SCENES) {
      const st = applyPatch(baseState(), scenePatch(sc, wled.effects, wled.palettes)!);
      expect(activeSceneId(st, wled.effects, wled.palettes), sc.id).toBe(sc.id);
    }
  });

  it('colour on a palette-only effect switches the palette to "* Color 1"', () => {
    const id = wled.effects.indexOf('Pacifica');
    const p = colorPatch([255, 0, 0], id, parseFxData(wled.fxdata[id], id), wled.palettes);
    expect(p).toEqual({ on: true, seg: { col: [[255, 0, 0]], pal: wled.palettes.indexOf('* Color 1') } });
  });

  it('colour on Solid only changes colour 1', () => {
    expect(colorPatch([0, 0, 255], 0, parseFxData(wled.fxdata[0], 0), wled.palettes)).toEqual({ on: true, seg: { col: [[0, 0, 255]] } });
  });

  it('colour on an effect that uses neither switches to Solid', () => {
    expect(colorPatch([1, 2, 3], 7, { usesColor: false, usesPalette: false, hasSpeed: true }, wled.palettes).seg).toMatchObject({ fx: 0 });
  });
});

describe('what the decoration shows', () => {
  const fxOf = (n: string) => wled.effects.indexOf(n);
  it('colour tick only when colour 1 is really visible', () => {
    const meta = (n: string) => parseFxData(wled.fxdata[fxOf(n)], fxOf(n));
    expect(colorVisible(0, 0, meta('Solid'), wled.palettes)).toBe(true);
    expect(colorVisible(fxOf('Pacifica'), 51, meta('Pacifica'), wled.palettes)).toBe(false);
    expect(colorVisible(fxOf('Twinklefox'), wled.palettes.indexOf('C9'), meta('Twinklefox'), wled.palettes)).toBe(false);
    expect(colorVisible(fxOf('Twinklefox'), wled.palettes.indexOf('* Color 1'), meta('Twinklefox'), wled.palettes)).toBe(true);
  });
  it('look = preset > scene > effect colour', () => {
    const xmas = SCENES.find((s) => s.id === 'xmas')!;
    const st = applyPatch(baseState(), scenePatch(xmas, wled.effects, wled.palettes)!);
    expect(currentLook(st, wled.effects, wled.palettes, {}, wled.fxdata, 'lt')).toMatchObject({ name: 'Kalėdos', stops: xmas.preview });
    const withPreset = { ...st, ps: 4 };
    expect(currentLook(withPreset, wled.effects, wled.palettes, { '4': { n: 'Mano', seg: [{ col: [[0, 0, 255]] }] } }, wled.fxdata, 'lt'))
      .toMatchObject({ name: 'Mano', stops: ['#0000ff', '#0000ff'] });
    const blue = applyPatch(baseState(), { seg: { fx: fxOf('Breathe'), pal: wled.palettes.indexOf('* Color 1'), col: [[0, 40, 255]] } });
    expect(currentLook(blue, wled.effects, wled.palettes, {}, wled.fxdata, 'en')).toMatchObject({ name: 'Breathe', stops: ['#0028ff', '#0028ff'] });
  });
});

describe('presets', () => {
  it('lists named presets 1..250 sorted, with colour previews', () => {
    const list = presetList({
      '0': {},
      '3': { n: 'Šventinis', seg: [{ col: [[255, 0, 0], [0, 255, 0], [0, 0, 0]] }] },
      '1': { n: 'Jaukus', seg: { col: [[255, 120, 20]] } },
      '2': { n: '  ' },
      '4': { n: 'Kaita', playlist: { ps: [1, 3] } },
      '100': { n: '~ 02-05 16:59:07 ~' }, // auto_save usermod entry seen on the real SLWF-03
    });
    expect(list.map((p) => [p.id, p.name, p.playlist])).toEqual([
      [1, 'Jaukus', false],
      [3, 'Šventinis', false],
      [4, 'Kaita', true],
    ]);
    expect(list[0].preview).toEqual(['#ff7814', '#ff7814']);
    expect(list[1].preview).toEqual(['#ff0000', '#00ff00']);
  });
  it('finds the first free slot', () => {
    expect(freePresetId({ '0': {}, '1': { n: 'a' }, '2': {} })).toBe(2);
    expect(freePresetId({})).toBe(1);
  });
});

describe('holiday and season scenes', () => {
  it('use only effects and palettes WLED 16.0.1 has, ids unique', () => {
    for (const s of SCENES) {
      expect(wled.effects, s.id).toContain(s.fx);
      if (s.pal) expect(wled.palettes, s.id).toContain(s.pal);
    }
    expect(new Set(SCENES.map((s) => s.id)).size).toBe(SCENES.length);
  });
  it('season ranges, also over New Year', () => {
    const ny = SCENES.find((s) => s.id === 'newyear')!;
    expect(inSeason(ny, new Date(2026, 11, 31))).toBe(true);
    expect(inSeason(ny, new Date(2027, 0, 3))).toBe(true);
    expect(inSeason(ny, new Date(2027, 0, 10))).toBe(false);
    expect(inSeason(SCENES.find((s) => s.id === 'candles')!, new Date())).toBe(false);
  });
  it("today's holiday comes first, everyday scenes before other holidays", () => {
    const names = wled.effects;
    const items = sceneItems(names, false, 'lt', new Date(2026, 11, 28));
    const dec = items.map((i) => i.key);
    const todays = items.filter((i) => i.today).map((i) => i.key);
    expect(todays).toEqual(expect.arrayContaining(['s:newyear', 's:garland', 's:winter']));
    expect(todays).not.toContain('s:easter');
    expect(dec.slice(0, todays.length)).toEqual(todays);
    expect(dec[todays.length]).toBe('s:candles');
    expect(dec.indexOf('s:easter')).toBeGreaterThan(dec.indexOf('s:fire'));
    const feb = sceneItems(names, false, 'lt', new Date(2027, 1, 16)).map((i) => i.key);
    expect(feb[0]).toBe('s:lithuania');
  });
  it('the library: 50+ scenes, every one in a known group, unique ids, real effects and palettes', () => {
    expect(SCENES.length).toBeGreaterThanOrEqual(50);
    expect(new Set(SCENES.map((s) => s.id)).size).toBe(SCENES.length);
    const groups = new Set(SCENE_GROUPS.map((g) => g.id));
    for (const s of SCENES) {
      expect(groups.has(s.group!), s.id).toBe(true);
      expect(wled.effects, s.id).toContain(s.fx);
      if (s.pal) expect(wled.palettes, s.id).toContain(s.pal);
    }
    for (const g of SCENE_GROUPS) expect(SCENES.some((s) => s.group === g.id), g.id).toBe(true);
  });
  it('the Lithuanian flag scene is recognised as active, and a different colour is not', () => {
    const lt = SCENES.find((s) => s.id === 'lithuania')!;
    const seg = scenePatch(lt, wled.effects, wled.palettes)!.seg as { fx: number; pal: number };
    const st = { on: true, bri: 128, seg: [{ id: 0, fx: seg.fx, pal: seg.pal, col: lt.col, sx: 40, ix: 128 }] } as unknown as WledState;
    expect(activeSceneId(st, wled.effects, wled.palettes)).toBe('lithuania');
    (st.seg[0] as { col: number[][] }).col = [[1, 2, 3]];
    expect(activeSceneId(st, wled.effects, wled.palettes)).toBeNull();
  });
});
