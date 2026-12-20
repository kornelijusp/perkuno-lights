import { describe, expect, it } from 'vitest';
import { frame, kindOf, mix, parseHex, type Kind } from './preview';

describe('preview', () => {
  it('maps WLED effect names to a character', () => {
    expect(kindOf('Solid')).toBe('steady');
    expect(kindOf(undefined)).toBe('steady');
    expect(kindOf('Candle Multi')).toBe('flicker');
    expect(kindOf('Fire 2012')).toBe('flicker');
    expect(kindOf('Breathe')).toBe('breathe');
    expect(kindOf('Twinklefox')).toBe('twinkle');
    expect(kindOf('Fireworks Starburst')).toBe('twinkle');
    expect(kindOf('Meteor')).toBe('chase');
    expect(kindOf('Pacifica')).toBe('wave');
    expect(kindOf('Something new')).toBe('wave');
  });

  it('reads colours and blends between them', () => {
    expect(parseHex('#ff8000')).toEqual([255, 128, 0]);
    expect(parseHex('nonsense')).toEqual([255, 180, 90]);
    expect(mix([[0, 0, 0], [200, 100, 50]], 0.5)).toEqual([100, 50, 25]);
    expect(mix([[9, 9, 9]], 0.7)).toEqual([9, 9, 9]);
    expect(mix([[0, 0, 0], [10, 10, 10]], 1.25)).toEqual(mix([[0, 0, 0], [10, 10, 10]], 0.25));
  });

  it('every character stays inside 0…1 for any light, moment and speed', () => {
    for (const kind of ['steady', 'breathe', 'flicker', 'twinkle', 'wave', 'chase'] as Kind[])
      for (const n of [1, 3, 12])
        for (let i = 0; i < n; i++)
          for (const t of [0, 0.37, 5.2, 999.9])
            for (const speed of [0, 128, 255, 999]) {
              const f = frame(kind, t, i, n, speed);
              expect(f.level).toBeGreaterThanOrEqual(0);
              expect(f.level).toBeLessThanOrEqual(1);
              expect(Number.isFinite(f.p)).toBe(true);
            }
  });

  it('a steady light does not move, candles do, and each candle differs', () => {
    expect(frame('steady', 1, 2, 10)).toEqual(frame('steady', 9, 2, 10));
    expect(frame('flicker', 1, 2, 10).level).not.toBe(frame('flicker', 1.4, 2, 10).level);
    expect(frame('flicker', 1.2, 2, 10).level).not.toBe(frame('flicker', 1.2, 3, 10).level);
    expect(frame('flicker', 1.2, 2, 10)).toEqual(frame('flicker', 1.2, 2, 10));
  });
});
