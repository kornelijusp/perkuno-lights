import { describe, expect, it } from 'vitest';
import { SCENES } from './catalog';
import { lampColors } from './looks';

describe('lights on a scene tile', () => {
  it('leaves out near-black colours, which would look like dead lights', () => {
    expect(lampColors(['#020617', '#1e3a8a', '#e0f2fe'], 5)).toEqual(['#1e3a8a', '#e0f2fe', '#1e3a8a', '#e0f2fe', '#1e3a8a']);
  });
  it('always gives the asked number of lights, grey when there is no colour', () => {
    expect(lampColors([], 3)).toEqual(['#a8a29a', '#a8a29a', '#a8a29a']);
    expect(lampColors(['#000000'], 2)).toEqual(['#a8a29a', '#a8a29a']);
  });
  it('every ready scene has a coloured light', () => {
    for (const s of SCENES) expect(lampColors(s.preview, 5), s.id).not.toContain('#a8a29a');
  });
});
