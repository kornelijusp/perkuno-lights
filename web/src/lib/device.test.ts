import { describe, expect, it } from 'vitest';
import { fitName } from './device.svelte';
import { freePresetId } from './catalog';

describe('scene names and places', () => {
  it('a name is cut to what WLED stores (32 bytes) at a letter, never inside one', () => {
    expect(fitName('  Jaukus vakaras ')).toBe('Jaukus vakaras');
    const cut = fitName('Žiemos šventė su žvakėmis ąžuole');
    expect(new TextEncoder().encode(cut).length).toBeLessThanOrEqual(32);
    expect('Žiemos šventė su žvakėmis ąžuole'.startsWith(cut)).toBe(true);
    expect(cut).not.toContain('\uFFFD');
    expect(fitName('🎄'.repeat(20))).toBe('🎄'.repeat(8));
  });
  it('places used by the schedule and the last state (240–250) are never given to a scene', () => {
    const full = Object.fromEntries(Array.from({ length: 239 }, (_, i) => [String(i + 1), { n: 'x' }]));
    expect(freePresetId(full)).toBe(-1);
    delete full['17'];
    expect(freePresetId(full)).toBe(17);
  });
});
