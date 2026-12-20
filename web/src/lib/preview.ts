// What the lights on the home screen do: a small imitation of the effect that is running on the decoration.
// It is not the real pixel data (that would load the controller) – only the character of the effect, its colours and speed.
export type Kind = 'steady' | 'breathe' | 'flicker' | 'twinkle' | 'wave' | 'chase';
export type Rgb = [number, number, number];

export function kindOf(fx: string | undefined): Kind {
  const n = (fx ?? '').toLowerCase();
  if (!n || n === 'solid') return 'steady';
  if (/breath|fade|heartbeat/.test(n)) return 'breathe';
  if (/candle|fire 2012|fireplace|flicker|lake/.test(n)) return 'flicker';
  if (/twinkle|glitter|sparkle|firework|dissolve|starburst/.test(n)) return 'twinkle';
  if (/meteor|chase|scan|comet|sweep|wipe|lighthouse/.test(n)) return 'chase';
  return 'wave';
}

export function parseHex(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [255, 180, 90];
  const v = parseInt(m[1], 16);
  return [v >> 16, (v >> 8) & 255, v & 255];
}

/** Colour at position p (wraps around) along the stops. */
export function mix(stops: Rgb[], p: number): Rgb {
  if (stops.length === 1) return stops[0];
  const x = (((p % 1) + 1) % 1) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const k = x - i;
  const a = stops[i];
  const b = stops[i + 1];
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

const hash = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** Random but steady: the same light at the same moment always gets the same value, changing smoothly. */
const noise = (i: number, t: number) => {
  const f = Math.floor(t);
  const k = t - f;
  const e = k * k * (3 - 2 * k);
  return hash(i, f) * (1 - e) + hash(i, f + 1) * e;
};

/** One light at one moment: where in the colours it is (p) and how bright (0…1). */
export function frame(kind: Kind, t: number, i: number, n: number, speed = 128): { p: number; level: number } {
  const s = Math.min(255, Math.max(0, speed)) / 255;
  const at = n > 1 ? i / (n - 1) : 0.5;
  switch (kind) {
    case 'steady':
      return { p: at, level: 1 };
    case 'breathe':
      return { p: at, level: 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(2 * Math.PI * t * (0.1 + s * 0.4))) };
    case 'flicker':
      return { p: 0.35 + 0.65 * noise(i + 40, t * (1.5 + s * 3)), level: 0.5 + 0.5 * noise(i, t * (3 + s * 8)) };
    case 'twinkle':
      return { p: hash(i, 7), level: Math.min(1, Math.max(0.06, noise(i * 7.3, t * (0.5 + s * 2)) ** 3 * 1.6)) };
    case 'chase': {
      const head = ((t * (0.25 + s * 0.9)) % 1.4) * (n - 1 + 0.4 * n) - 0.2 * n;
      const d = head - i;
      return { p: at, level: d < 0 ? 0.05 : Math.max(0.05, Math.exp(-d * 0.9)) };
    }
    default:
      return { p: at * 0.8 + t * (0.03 + s * 0.14), level: 0.62 + 0.38 * Math.sin(2 * Math.PI * (at * 1.3 - t * (0.12 + s * 0.5))) };
  }
}
