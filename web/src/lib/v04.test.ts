import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DEFAULT_FAVS, EFFECTS, PALETTES, SCENES, fxControls, fxDefaults, lookKey, sliderLabel } from './catalog';
import { effectItems, pickItems, presetItems, sceneItems } from './looks';
import { whiteAt, whiteOf } from './color';
import { applyPatch } from './wled/patch';
import type { WledState } from './wled/types';

const data = JSON.parse(readFileSync(new URL('../../tools/wled-16.0.1.json', import.meta.url), 'utf8')) as {
  effects: string[];
  palettes: string[];
  fxdata: string[];
};
const fx = (name: string) => data.effects.indexOf(name);
const fd = (name: string) => data.fxdata[fx(name)];
const state = (seg: Partial<WledState['seg'][0]>, extra: Partial<WledState> = {}): WledState =>
  ({ on: true, bri: 128, transition: 7, ps: -1, pl: -1, nl: { on: false, dur: 60, mode: 1, tbri: 0, rem: -1 }, mainseg: 0,
    seg: [{ id: 0, on: true, bri: 255, col: [[255, 120, 20], [0, 0, 0], [0, 0, 0]], fx: 0, sx: 128, ix: 128, pal: 0, ...seg }], ...extra }) as WledState;

describe('default scene', () => {
  it('Candles is the first scene and the first favourite', () => {
    expect(SCENES[0].id).toBe('candles');
    expect(DEFAULT_FAVS[0]).toBe('s:candles');
  });
  it('every default favourite is a real scene', () => {
    for (const k of DEFAULT_FAVS) expect(SCENES.some((s) => `s:${s.id}` === k)).toBe(true);
  });
});

describe('fxControls (real WLED 16.0.1 fxdata)', () => {
  it('Solid has no sliders, one colour, no palette', () => {
    const c = fxControls(fd('Solid'), 0);
    expect(c.sliders).toEqual([]);
    expect(c.colors).toEqual([true, false, false]);
    expect(c.usesPalette).toBe(false);
  });
  it('Candle Multi has speed and intensity, two colours, palette', () => {
    const c = fxControls(fd('Candle Multi'), fx('Candle Multi'));
    expect(c.sliders.map((s) => s.key)).toEqual(['sx', 'ix']);
    expect(c.colors).toEqual([true, true, false]);
    expect(c.usesPalette).toBe(true);
  });
  it('Fire 2012 names its own sliders and skips the empty third one', () => {
    const c = fxControls(fd('Fire 2012'), fx('Fire 2012'));
    expect(c.sliders.map((s) => [s.key, s.label])).toEqual([['sx', 'Cooling'], ['ix', 'Spark rate'], ['c2', '2D Blur'], ['c3', 'Boost']]);
    expect(c.sliders.find((s) => s.key === 'c3')?.max).toBe(31);
    expect(c.colors).toEqual([false, false, false]);
  });
  it('Pacifica has no colour slots', () => {
    expect(fxControls(fd('Pacifica'), fx('Pacifica')).colors).toEqual([false, false, false]);
  });
  it('missing fxdata falls back to speed + intensity', () => {
    expect(fxControls(undefined, 5).sliders.map((s) => s.key)).toEqual(['sx', 'ix']);
    expect(fxControls(undefined, 0).sliders).toEqual([]);
  });
  it('every curated effect parses', () => {
    for (const e of EFFECTS) expect(() => fxControls(fd(e.name), fx(e.name))).not.toThrow();
  });
});

describe('fxDefaults', () => {
  it('reads the effect defaults', () => {
    expect(fxDefaults(fd('Candle Multi'))).toMatchObject({ sx: 96, ix: 224, pal: 0 });
    expect(fxDefaults(fd('Fire 2012'))).toMatchObject({ sx: 64, ix: 160, pal: 35, c2: 128 });
  });
  it('uses WLED standard values when the effect gives none', () => {
    expect(fxDefaults(fd('Breathe'))).toEqual({ sx: 128, ix: 128, pal: 0, c1: 128, c2: 128, c3: 16 });
  });
});

describe('palettes and labels', () => {
  it('every offered palette exists in WLED 16.0.1', () => {
    for (const p of PALETTES) expect(data.palettes, p.name).toContain(p.name);
    expect(PALETTES.length).toBe(12);
  });
  it('slider labels are translated, unknown ones pass through', () => {
    expect(sliderLabel('Effect speed', 'lt')).toBe('Greitis');
    expect(sliderLabel('Effect speed', 'en')).toBe('Speed');
    expect(sliderLabel('Spark rate', 'lt')).toBe('Kibirkštys');
    expect(sliderLabel('Nežinomas', 'lt')).toBe('Nežinomas');
  });
});

describe('lookKey and favourites', () => {
  it('own preset wins over scene', () => {
    expect(lookKey(state({ fx: fx('Candle Multi') }, { ps: 3 }), data.effects, data.palettes, { '3': { n: 'Vakaras' } })).toBe('p:3');
  });
  it('the hidden last-state preset (after a power cut) does not hide the scene', () => {
    const presets = { '250': { n: '~ 12-19 11:34:02 ~' }, '3': { n: 'Vakaras' } };
    expect(lookKey(state({ fx: fx('Candle Multi') }, { ps: 250 }), data.effects, data.palettes, presets)).toBe('s:candles');
    expect(lookKey(state({ fx: fx('Breathe') }, { ps: 9 }), data.effects, data.palettes, presets)).toBe('e:Breathe');
  });
  it('recognises the Candles scene and a plain effect', () => {
    expect(lookKey(state({ fx: fx('Candle Multi') }), data.effects, data.palettes)).toBe('s:candles');
    expect(lookKey(state({ fx: fx('Breathe') }), data.effects, data.palettes)).toBe('e:Breathe');
  });
  it('pickItems keeps the saved order and drops keys that no longer exist', () => {
    const all = [...sceneItems(data.effects, false, 'lt'), ...effectItems(data.effects, false, 'lt'), ...presetItems({ '2': { n: 'Vakaras' } })];
    const got = pickItems(['p:2', 's:ocean', 'p:9', 'e:Breathe', 's:nera'], all);
    expect(got.map((i) => i.key)).toEqual(['p:2', 's:ocean', 'e:Breathe']);
    expect(got[0].name).toBe('Vakaras');
  });
  it('sound scenes are hidden without a microphone', () => {
    expect(sceneItems(data.effects, false, 'lt').some((i) => i.note === 'music')).toBe(false);
    expect(sceneItems(data.effects, true, 'lt').some((i) => i.note === 'music')).toBe(true);
  });
});

describe('white temperature and sync patch', () => {
  it('goes from warm through neutral to cool', () => {
    expect(whiteAt(0)).toEqual([255, 150, 60]);
    expect(whiteAt(50)).toEqual([255, 230, 200]);
    expect(whiteAt(100)).toEqual([200, 225, 255]);
    expect(whiteAt(-5)).toEqual([255, 150, 60]);
    for (let t = 0; t <= 100; t++) expect(whiteOf(whiteAt(t)), String(t)).toBe(t); // the slider shows where the light really is
    expect(whiteOf([255, 0, 0])).toBeNull();
    expect(whiteOf(undefined)).toBeNull();
  });
  it('applyPatch merges udpn, transition and reverse', () => {
    const s = applyPatch(state({}), { transition: 0, udpn: { send: true }, seg: { rev: true, c1: 40 } });
    expect(s.transition).toBe(0);
    expect(s.udpn).toMatchObject({ send: true, rgrp: 1 });
    expect(s.seg[0]).toMatchObject({ rev: true, c1: 40 });
  });
});
