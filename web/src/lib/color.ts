import type { RGB } from './wled/types';

export const toHex = (c: RGB | undefined): string =>
  '#' + [0, 1, 2].map((i) => Math.max(0, Math.min(255, Math.round(c?.[i] ?? 0))).toString(16).padStart(2, '0')).join('');

export function fromHex(hex: string): RGB {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
  const n = parseInt(full.slice(0, 6), 16);
  if (Number.isNaN(n)) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const isBlack = (c: RGB | undefined) => !c || (c[0] + c[1] + c[2] + (c[3] ?? 0) === 0);

export const sameColor = (a: RGB | undefined, b: RGB | undefined) =>
  !!a && !!b && Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 6;

export const percent = (bri: number) => Math.max(1, Math.round((bri / 255) * 100));

/** White from warm (0) through neutral (50) to cool (100), mixed for an RGB strip without a white chip. */
export function whiteAt(t: number): RGB {
  const stops: RGB[] = [[255, 150, 60], [255, 230, 200], [200, 225, 255]];
  const x = Math.max(0, Math.min(100, t)) / 50;
  const i = x >= 1 ? 1 : 0;
  const f = x - i;
  return [0, 1, 2].map((k) => Math.round(stops[i][k] + (stops[i + 1][k] - stops[i][k]) * f));
}

/** Colours a WS2812B (RGB) strip shows well; warm white is mixed because the strip has no white chip. */
export const SWATCHES: { id: string; rgb: RGB }[] = [
  { id: 'warm', rgb: [255, 150, 60] },
  { id: 'white', rgb: [255, 230, 200] },
  { id: 'red', rgb: [255, 0, 0] },
  { id: 'orange', rgb: [255, 80, 0] },
  { id: 'gold', rgb: [255, 170, 0] },
  { id: 'green', rgb: [0, 255, 40] },
  { id: 'cyan', rgb: [0, 200, 255] },
  { id: 'blue', rgb: [0, 40, 255] },
  { id: 'violet', rgb: [150, 0, 255] },
  { id: 'pink', rgb: [255, 30, 110] },
];

/** Where on the warm–cool scale a colour lies (the opposite of whiteAt); null when it is not a white. */
export function whiteOf(c: RGB | undefined): number | null {
  if (!c) return null;
  const off = (t: number) => whiteAt(t).reduce((d, v, i) => d + Math.abs(v - c[i]), 0);
  let best = 0;
  for (let t = 1; t <= 100; t++) if (off(t) < off(best)) best = t;
  return off(best) < 6 ? best : null;
}
