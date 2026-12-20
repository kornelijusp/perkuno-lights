// Shapes of the WLED JSON API used by this UI (checked against WLED v16.0.1 json.cpp).
export type RGB = number[]; // [r, g, b] or [r, g, b, w]

export interface Segment {
  id: number;
  start: number;
  stop: number;
  len?: number;
  on: boolean;
  bri: number;
  col: RGB[];
  fx: number;
  sx: number;
  ix: number;
  pal: number;
  c1?: number;
  c2?: number;
  c3?: number;
  rev?: boolean;
  sel?: boolean;
  n?: string;
  [k: string]: unknown;
}

export interface Nightlight {
  on: boolean;
  dur: number; // minutes, 1..255
  mode: number; // 0 instant, 1 fade, 2 color fade, 3 sunrise
  tbri: number;
  rem: number; // seconds left, -1 when off
}

export interface WledState {
  on: boolean;
  bri: number;
  transition?: number;
  ps: number;
  pl: number;
  nl: Nightlight;
  mainseg?: number;
  seg: Segment[];
  AudioReactive?: { on: boolean };
  /** WLED UDP sync: send = notify other decorations, sgrp/rgrp = send/receive group bitmasks. */
  udpn?: { send: boolean; recv: boolean; sgrp: number; rgrp: number };
  [k: string]: unknown;
}

export interface WledInfo {
  ver: string;
  vid?: number;
  name: string;
  ip?: string;
  mac?: string;
  arch?: string;
  leds: { count: number; pwr?: number; fps?: number; maxpwr?: number };
  wifi?: { signal?: number; rssi?: number };
  u?: Record<string, unknown>;
  /** Added by the Perkuno firmware usermod (perkuno_ui): built-in UI version and the stock WLED UI path. */
  perkuno?: { stored?: number; ui?: string; fw?: string; model?: { code: string; name: string; ok?: boolean; why?: string }; full?: string; remote?: RemoteInfo; lock?: { on: boolean; peers?: number; sync?: boolean } };
  /** WLED release name of the build (board variant), e.g. PERKUNO_SLWF03. */
  release?: string;
  [k: string]: unknown;
}

/** Control from outside the home (fw 0.6.0+). `link`, `code` and `ttl` are only reported on the home network. */
export interface RemoteInfo {
  on: boolean;
  /** Connected to the relay. */
  conn: boolean;
  phones: number;
  link?: string;
  code?: string;
  ttl?: number;
}

export interface WledNode {
  name: string;
  type: number;
  ip: string;
  age: number;
  vid: number;
}

export interface Preset {
  n?: string;
  ql?: string;
  on?: boolean;
  bri?: number;
  seg?: SegPatch | SegPatch[];
  playlist?: unknown;
  [k: string]: unknown;
}

export type Presets = Record<string, Preset>;

export type SegPatch = {
  id?: number;
  on?: boolean;
  bri?: number;
  col?: RGB[];
  fx?: number;
  fxdef?: boolean; // WLED: load the effect's default speed/intensity/palette before the values in this patch
  sx?: number;
  ix?: number;
  pal?: number;
  c1?: number;
  c2?: number;
  c3?: number;
  rev?: boolean;
  sel?: boolean;
  n?: string;
};

export interface StatePatch {
  on?: boolean | 't';
  bri?: number;
  transition?: number;
  ps?: number;
  nl?: Partial<Nightlight>;
  udpn?: Partial<NonNullable<WledState['udpn']>>;
  seg?: SegPatch | SegPatch[];
  psave?: number;
  pdel?: number;
  n?: string;
  ib?: boolean;
  sb?: boolean;
  v?: boolean;
  [k: string]: unknown;
}

export interface WledSnapshot {
  state: WledState;
  info: WledInfo;
  effects: string[];
  palettes: string[];
}
