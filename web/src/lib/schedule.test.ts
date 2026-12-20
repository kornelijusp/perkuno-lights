import { describe, expect, it } from 'vitest';
import { DEFAULT, LT_CENTRE, PS_OFF, PS_ON, PS_WAKE, SUNSET, WORKDAYS, readSchedule, writeSchedule } from './schedule';

describe('schedule on WLED timers', () => {
  it('writes timers + clock and keeps the owner\'s other timers; reads them back', () => {
    const other = { en: 1, hour: 6, min: 0, macro: 3, dow: 127 };
    const s = structuredClone(DEFAULT);
    s.sunsetOn = { en: true, offset: -15 };
    s.offAt = { en: true, h: 23, m: 30 };
    s.wake = { en: true, h: 7, m: 0, dur: 30, days: WORKDAYS };
    const { cfgPatch, store } = writeSchedule({ timers: { ins: [other, { en: 1, hour: 1, min: 0, macro: PS_OFF }] } }, s, 'lt');
    expect(cfgPatch.if.ntp).toEqual({ en: true, tz: 3, ...LT_CENTRE });
    const ins = cfgPatch.timers.ins;
    expect(ins[0]).toEqual(other);
    expect(ins.find((t) => t.macro === PS_ON)).toMatchObject({ hour: SUNSET, min: -15, dow: 127 });
    expect(ins.find((t) => t.macro === PS_OFF)).toMatchObject({ hour: 23, min: 30 });
    expect(ins.find((t) => t.macro === PS_WAKE)).toMatchObject({ hour: 6, min: 30, dow: WORKDAYS });
    expect(ins.filter((t) => t.macro === PS_OFF)).toHaveLength(1);
    expect(store.find((x) => x.id === PS_WAKE)!.cmd).toEqual({ on: false, nl: { on: true, dur: 30, mode: 3, tbri: 255 } });
    const presets = { [PS_WAKE]: { nl: { dur: 30 } } };
    expect(readSchedule({ timers: { ins } }, presets)).toEqual(s);
  });
  it('a wake-up just after midnight starts the evening before (days shift too) and reads back the same', () => {
    const s = structuredClone(DEFAULT);
    s.wake = { en: true, h: 0, m: 10, dur: 30, days: 1 }; // Monday 00:10
    const t = writeSchedule({}, s, 'en').cfgPatch.timers.ins[0];
    expect(t).toMatchObject({ hour: 23, min: 40, dow: 64 }); // Sunday 23:40
    expect(readSchedule({ timers: { ins: [t] } }, { [PS_WAKE]: { nl: { dur: 30 } } }).wake).toEqual(s.wake);
  });
  it('switching off deletes the presets and the timers, keeps a place the owner set', () => {
    const { cfgPatch, store } = writeSchedule({ if: { ntp: { lt: 54.9, ln: 23.9 } }, timers: { ins: [{ en: 1, hour: SUNSET, macro: PS_ON }] } }, DEFAULT, 'lt');
    expect(cfgPatch.timers.ins).toEqual([]);
    expect(cfgPatch.if.ntp).toEqual({ en: true, tz: 3 });
    expect(store.every((x) => x.cmd === null)).toBe(true);
  });
  it('sunset offset is clamped to what WLED accepts', () => {
    const s = structuredClone(DEFAULT);
    s.sunsetOn = { en: true, offset: -300 };
    expect(writeSchedule({}, s, 'lt').cfgPatch.timers.ins[0].min).toBe(-120);
  });
});
