import type { Segment, SegPatch, StatePatch, WledState } from './types';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));

function mergeSeg(seg: Segment, p: SegPatch): Segment {
  const { col, fxdef: _fxdef, ...rest } = p;
  const next = { ...seg, ...rest } as Segment;
  if (col) {
    const merged = seg.col.map((c) => [...c]);
    col.forEach((c, i) => {
      if (Array.isArray(c) && c.length >= 3) merged[i] = [...c];
    });
    next.col = merged;
  }
  return next;
}

/** Index of the segment the simple UI treats as "the" decoration (WLED main segment). */
export function mainSegIndex(state: WledState): number {
  const byId = state.seg.findIndex((s) => s.id === state.mainseg);
  if (byId >= 0) return byId;
  const sel = state.seg.findIndex((s) => s.sel);
  return sel >= 0 ? sel : 0;
}

/**
 * Optimistic local copy of what WLED will do with a patch (json.cpp deserializeState):
 * bri > 0 without "on" turns the light on; "seg" as an object applies to all selected segments,
 * as an array by position/id; a manual segment change ends the active preset.
 */
export function applyPatch(state: WledState, patch: StatePatch): WledState {
  const next: WledState = {
    ...state,
    nl: { ...state.nl },
    seg: state.seg.map((s) => ({ ...s, col: s.col.map((c) => [...c]) })),
  };
  if (patch.bri !== undefined) {
    next.bri = clamp(patch.bri, 0, 255);
    if (patch.on === undefined && next.bri > 0) next.on = true;
  }
  if (patch.on !== undefined) next.on = patch.on === 't' ? !state.on : patch.on;
  if (patch.nl) {
    Object.assign(next.nl, patch.nl);
    if (patch.nl.on !== undefined) next.nl.rem = patch.nl.on ? next.nl.dur * 60 : -1;
  }
  if (patch.seg) {
    if (Array.isArray(patch.seg)) {
      patch.seg.forEach((p, i) => {
        const id = p.id ?? i;
        const k = next.seg.findIndex((s) => s.id === id);
        if (k >= 0) next.seg[k] = mergeSeg(next.seg[k], p);
      });
    } else {
      const p = patch.seg;
      if (p.id !== undefined) {
        const k = next.seg.findIndex((s) => s.id === p.id);
        if (k >= 0) next.seg[k] = mergeSeg(next.seg[k], p);
      } else {
        const anySel = next.seg.some((s) => s.sel);
        const main = mainSegIndex(next);
        next.seg = next.seg.map((s, i) => ((anySel ? s.sel : i === main) ? mergeSeg(s, p) : s));
      }
    }
    if (patch.ps === undefined) next.ps = -1;
  }
  if (patch.ps !== undefined) next.ps = patch.ps;
  if (patch.transition !== undefined) next.transition = patch.transition;
  if (patch.udpn) next.udpn = { send: false, recv: true, sgrp: 1, rgrp: 1, ...state.udpn, ...patch.udpn };
  return next;
}
