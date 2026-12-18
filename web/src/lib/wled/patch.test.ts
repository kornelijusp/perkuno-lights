import { describe, expect, it } from 'vitest';
import { applyPatch, mainSegIndex } from './patch';
import type { WledState } from './types';

const st = (): WledState => ({
  on: false,
  bri: 100,
  ps: 2,
  pl: -1,
  mainseg: 1,
  nl: { on: false, dur: 60, mode: 1, tbri: 0, rem: -1 },
  seg: [
    { id: 0, start: 0, stop: 30, on: true, bri: 255, col: [[1, 1, 1], [0, 0, 0]], fx: 0, sx: 128, ix: 128, pal: 0, sel: false },
    { id: 1, start: 30, stop: 60, on: true, bri: 255, col: [[2, 2, 2], [0, 0, 0]], fx: 0, sx: 128, ix: 128, pal: 0, sel: true },
  ],
});

describe('applyPatch mirrors WLED deserializeState', () => {
  it('bri > 0 without "on" turns the light on', () => {
    expect(applyPatch(st(), { bri: 50 })).toMatchObject({ on: true, bri: 50 });
  });
  it('"t" toggles', () => {
    expect(applyPatch(st(), { on: 't' }).on).toBe(true);
  });
  it('seg object applies to selected segments only and ends the preset', () => {
    const n = applyPatch(st(), { seg: { fx: 9, col: [[9, 9, 9]] } });
    expect(n.seg[0].fx).toBe(0);
    expect(n.seg[1].fx).toBe(9);
    expect(n.seg[1].col).toEqual([[9, 9, 9], [0, 0, 0]]);
    expect(n.ps).toBe(-1);
  });
  it('seg array applies by id/position; fxdef is not stored locally', () => {
    const n = applyPatch(st(), { seg: [{ id: 0, sx: 10, fxdef: true }] });
    expect(n.seg[0].sx).toBe(10);
    expect('fxdef' in n.seg[0]).toBe(false);
  });
  it('preset id is kept when given', () => {
    expect(applyPatch(st(), { ps: 5 }).ps).toBe(5);
  });
  it('nightlight sets remaining seconds', () => {
    expect(applyPatch(st(), { nl: { on: true, dur: 30 } }).nl).toMatchObject({ on: true, dur: 30, rem: 1800 });
    expect(applyPatch(st(), { nl: { on: false } }).nl.rem).toBe(-1);
  });
  it('does not mutate the input', () => {
    const a = st();
    applyPatch(a, { bri: 1, seg: { col: [[5, 5, 5]] } });
    expect(a).toEqual(st());
  });
  it('main segment follows mainseg', () => {
    expect(mainSegIndex(st())).toBe(1);
  });
});
