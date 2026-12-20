// WLED 16.0.1 behaviour shared by the Node mock (tools/mock-wled.mjs) and the in-browser demo (tools/make-demo.mjs).
// Mirrors json.cpp deserializeState/serializeState for the fields the simple UI uses. No Node or DOM APIs here.
export function createWled({ data, name = 'Stiklo blokelis', leds = 60, audio = true, peers = [], ip = '', mac = 'a0b1c2d3e4f5' }) {
  const seg0 = () => ({
    id: 0, start: 0, stop: leds, len: leds, grp: 1, spc: 0, of: 0, on: true, frz: false, bri: 255, cct: 127, set: 0,
    col: [[255, 150, 60, 0], [0, 0, 0, 0], [0, 0, 0, 0]], fx: 0, sx: 128, ix: 128, pal: 0, c1: 128, c2: 128, c3: 16,
    sel: true, rev: false, mi: false, o1: false, o2: false, o3: false, si: 0, m12: 0, bm: 0,
  });
  const freshState = () => ({
    on: true, bri: 128, transition: 7, ps: -1, pl: -1, ledmap: 0,
    ...(audio ? { AudioReactive: { on: true } } : {}),
    nl: { on: false, dur: 60, mode: 1, tbri: 0, rem: -1 },
    udpn: { send: false, recv: true, sgrp: 1, rgrp: 1 }, lor: 0, mainseg: 0, seg: [seg0()],
  });
  const freshPresets = () => ({
    0: {},
    1: { n: 'Jaukus vakaras', on: true, bri: 90, transition: 7, mainseg: 0, seg: [{ id: 0, fx: 102, sx: 96, ix: 224, pal: 0, col: [[255, 120, 20], [0, 0, 0], [0, 0, 0]] }] },
    2: { n: 'Šventinis', on: true, bri: 200, transition: 7, mainseg: 0, seg: [{ id: 0, fx: 80, sx: 80, ix: 170, pal: 48, col: [[255, 0, 0], [0, 255, 40], [0, 0, 255]] }] },
  });

  let state = freshState();
  let presets = freshPresets();
  let nlStart = 0;
  let cfg = {};
  const store = {}; // small files written through /upload (demo only; the Node mock keeps its own file map)
  const merge = (a, b) => { for (const k in b) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) a[k] = merge(a[k] && typeof a[k] === 'object' ? a[k] : {}, b[k]); else a[k] = b[k]; } return a; };
  const listeners = new Set();
  const emit = () => listeners.forEach((f) => f());

  const fxDefaults = (fx) => {
    const parts = (data.fxdata[fx] || '').split(';');
    const out = {};
    for (const kv of (parts[4] || '').split(',')) {
      const [k, v] = kv.split('=');
      if (['sx', 'ix', 'pal', 'c1', 'c2', 'c3'].includes(k) && v !== undefined) out[k] = Number(v);
    }
    return out;
  };

  function applySeg(s, p) {
    if (p.fx !== undefined && p.fx !== s.fx) {
      s.fx = p.fx;
      if (p.fxdef) Object.assign(s, { sx: 128, ix: 128, pal: 0 }, fxDefaults(p.fx));
    }
    for (const k of ['sx', 'ix', 'pal', 'bri', 'on', 'sel', 'n', 'c1', 'c2', 'c3', 'rev']) if (p[k] !== undefined) s[k] = p[k];
    if (Array.isArray(p.col)) p.col.forEach((c, i) => Array.isArray(c) && c.length >= 3 && (s.col[i] = [c[0], c[1], c[2], c[3] ?? 0]));
  }

  function applyState(p, fromPreset = false) {
    const before = !!state.bri && state.on;
    if (p.bri !== undefined) state.bri = Math.max(0, Math.min(255, p.bri));
    if (p.on === 't') state.on = !before;
    else if (p.on !== undefined) state.on = !!p.on;
    else if (p.bri !== undefined && p.bri > 0) state.on = true;
    if (p.transition !== undefined) state.transition = p.transition;
    if (p.udpn) { Object.assign(state.udpn, p.udpn); state.udpn.recv = state.udpn.rgrp !== 0; }
    if (p.nl) {
      Object.assign(state.nl, p.nl);
      if (p.nl.on) nlStart = Date.now();
    }
    if (p.seg) {
      if (Array.isArray(p.seg)) p.seg.forEach((sp, i) => { const s = state.seg.find((x) => x.id === (sp.id ?? i)); if (s) applySeg(s, sp); });
      else if (p.seg.id !== undefined) { const s = state.seg.find((x) => x.id === p.seg.id); if (s) applySeg(s, p.seg); }
      else state.seg.filter((s) => s.sel).forEach((s) => applySeg(s, p.seg));
      if (!fromPreset) state.ps = -1;
    }
    if (p.ps !== undefined && presets[p.ps] && presets[p.ps].n) {
      applyState({ ...presets[p.ps], ps: undefined, n: undefined }, true);
      state.ps = Number(p.ps);
    }
    if (p.psave > 0 && p.psave < 251) {
      presets[p.psave] = {
        n: p.n || `Preset ${p.psave}`, on: state.on, ...(p.ib ? { bri: state.bri } : {}), transition: state.transition, mainseg: 0,
        seg: state.seg.map((s) => ({ id: s.id, fx: s.fx, sx: s.sx, ix: s.ix, pal: s.pal, col: s.col.map((c) => c.slice(0, 3)) })),
      };
      state.ps = Number(p.psave);
    }
    if (p.pdel > 0) delete presets[p.pdel];
  }

  function snapshot() {
    const s = JSON.parse(JSON.stringify(state));
    s.nl.rem = s.nl.on ? Math.max(0, s.nl.dur * 60 - Math.floor((Date.now() - nlStart) / 1000)) : -1;
    return s;
  }

  function info(extra = {}) {
    const c = state.seg[0].col[0];
    const pwr = state.on ? Math.round(leds * 60 * ((c[0] + c[1] + c[2]) / 765) * (state.bri / 255)) + 50 : 50;
    return {
      ver: '16.0.1', vid: 2607070, cn: 'Niobium', release: 'ESP32', repo: 'wled/WLED', deviceId: 'mock-' + name,
      leds: { count: leds, pwr, fps: 42, maxpwr: 2000, maxseg: 32, bootps: 0, seglc: [1], lc: 1, rgbw: false, wv: 0, cct: 0 },
      str: false, name, udpport: 21324, simplifiedui: false, live: false, liveseg: -1, lm: '', lip: '', ws: 0,
      fxcount: data.effects.length, palcount: data.palettes.length, cpalcount: 0, maps: [{ id: 0 }],
      wifi: { bssid: '00:00:00:00:00:00', rssi: -58, signal: 84, channel: 6, ap: false }, fs: { u: 12, t: 983, pmt: 0 }, ndc: peers.length,
      arch: 'esp32', core: 'v4.4.7', clock: 240, flash: 16, lwip: 0, freeheap: 180000, uptime: 0, time: new Date().toISOString(),
      opt: 79, brand: 'WLED', product: 'FOSS', mac, ip,
      ...(audio ? { u: { AudioReactive: ['<i>on</i>'] } } : {}),
      ...extra,
    };
  }

  return {
    data,
    snapshot,
    info,
    presets: () => presets,
    cfg: () => cfg,
    applyCfg(p) { merge(cfg, p); },
    store,
    nodes: () => peers.map((p, i) => (typeof p === 'string'
      ? { name: `Dekoracija ${i + 2}`, type: 32, ip: p, age: 0, vid: 2607070 }
      : { type: 32, age: 0, vid: 2607070, ...p })),
    apply(p) {
      applyState(p);
      emit();
    },
    reset() {
      state = freshState();
      presets = freshPresets();
      cfg = {};
      for (const k in store) delete store[k];
      emit();
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /** Call once a second: ends an expired nightlight like WLED does. */
    tick() {
      if (state.nl.on && Date.now() - nlStart >= state.nl.dur * 60000) {
        state.nl.on = false;
        if (state.nl.tbri === 0) state.on = false;
        emit();
      }
    },
  };
}
