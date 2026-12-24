// The app's schedule on WLED's own timers (cfg.timers.ins, checked every minute by the decoration itself, ntp.cpp):
// "on at sunset", "off at a time" and a wake-up light. Each timer runs a command preset 247–249 that the Perkuno
// firmware (fw 0.7.1+, perkuno_ui.cpp writeStored) saves without running it. Other timers of the owner are kept.
export const PS_ON = 247;
export const PS_OFF = 248;
export const PS_WAKE = 249;
const OURS = [PS_ON, PS_OFF, PS_WAKE];
/** WLED: hour 254 = sunset (minute = offset, -120…120); dow bit 0 = Monday … bit 6 = Sunday. */
export const SUNSET = 254;
export const ALL_DAYS = 127;
export const WORKDAYS = 31;
/** Lithuania's centre: sunset anywhere in the country is within about ±12 min of it. */
export const LT_CENTRE = { lt: 55.17, ln: 23.88 };

export interface Schedule {
  sunsetOn: { en: boolean; offset: number };
  offAt: { en: boolean; h: number; m: number };
  wake: { en: boolean; h: number; m: number; dur: number; days: number };
}
interface Timer {
  en?: number;
  hour?: number;
  min?: number;
  macro?: number;
  dow?: number;
  start?: { mon: number; day: number };
  end?: { mon: number; day: number };
}
type Cfg = { timers?: { ins?: Timer[] }; if?: { ntp?: { en?: boolean; tz?: number; lt?: number; ln?: number } } };
type Presets = Record<string, { nl?: { dur?: number } } | undefined>;

export const DEFAULT: Schedule = {
  sunsetOn: { en: false, offset: 0 },
  offAt: { en: false, h: 23, m: 0 },
  wake: { en: false, h: 7, m: 0, dur: 30, days: WORKDAYS },
};

/** Days one earlier (a wake-up that starts before midnight starts on the previous day). */
const dayBefore = (d: number) => ((d >> 1) | ((d & 1) << 6)) & 127;
const dayAfter = (d: number) => ((d << 1) | (d >> 6)) & 127;

export function readSchedule(cfg: Cfg, presets: Presets): Schedule {
  const s: Schedule = structuredClone(DEFAULT);
  for (const t of cfg.timers?.ins ?? []) {
    const en = !!t.en;
    if (t.macro === PS_ON && t.hour === SUNSET) s.sunsetOn = { en, offset: t.min ?? 0 };
    else if (t.macro === PS_OFF && (t.hour ?? 99) < 24) s.offAt = { en, h: t.hour ?? 23, m: t.min ?? 0 };
    else if (t.macro === PS_WAKE && (t.hour ?? 99) < 24) {
      const dur = Math.min(60, Math.max(5, presets[PS_WAKE]?.nl?.dur ?? 30));
      let at = (t.hour ?? 0) * 60 + (t.min ?? 0) + dur; // the timer starts the sunrise; the light is full at `at`
      let days = t.dow ?? ALL_DAYS;
      if (at >= 1440) {
        at -= 1440;
        days = dayAfter(days);
      }
      s.wake = { en, h: Math.floor(at / 60), m: at % 60, dur, days };
    }
  }
  return s;
}

/** What to send: the /json/cfg patch (timers + clock) and the presets for /json/state {"perkuno":{"store":…}}. */
export function writeSchedule(cfg: Cfg, s: Schedule, lang: 'lt' | 'en') {
  const others = (cfg.timers?.ins ?? []).filter((t) => !OURS.includes(t.macro ?? 0));
  const ours: Timer[] = [];
  const year = { start: { mon: 1, day: 1 }, end: { mon: 12, day: 31 } };
  if (s.sunsetOn.en) ours.push({ en: 1, hour: SUNSET, min: Math.max(-120, Math.min(120, Math.round(s.sunsetOn.offset))), macro: PS_ON, dow: ALL_DAYS, ...year });
  if (s.offAt.en) ours.push({ en: 1, hour: s.offAt.h, min: s.offAt.m, macro: PS_OFF, dow: ALL_DAYS, ...year });
  if (s.wake.en && s.wake.days) {
    const dur = Math.min(60, Math.max(5, Math.round(s.wake.dur)));
    let start = s.wake.h * 60 + s.wake.m - dur;
    let days = s.wake.days;
    if (start < 0) {
      start += 1440;
      days = dayBefore(days);
    }
    ours.push({ en: 1, hour: Math.floor(start / 60), min: start % 60, macro: PS_WAKE, dow: days, ...year });
  }
  const ntp = cfg.if?.ntp ?? {};
  const hasPlace = !!ntp.lt && !!ntp.ln;
  const cfgPatch = {
    // the decoration needs the time (NTP), a time zone (Lithuanian with summer time, WLED zone 3, unless one is already
    // chosen) and a place for sunset
    if: { ntp: { en: true, tz: ntp.tz || 3, ...(hasPlace ? {} : LT_CENTRE) } },
    timers: { ins: [...others, ...ours] },
  };
  const n = (lt: string, en: string) => `~ ${lang === 'lt' ? lt : en} ~`;
  const store = [
    { id: PS_ON, n: n('Įjungti', 'On'), cmd: s.sunsetOn.en ? { on: true } : null },
    { id: PS_OFF, n: n('Išjungti', 'Off'), cmd: s.offAt.en ? { on: false } : null },
    // sunrise mode (3) runs only from "off": the preset turns off first, the nightlight then rises to the last brightness
    { id: PS_WAKE, n: n('Pažadinimas', 'Wake-up'), cmd: s.wake.en ? { on: false, nl: { on: true, dur: Math.min(60, Math.max(5, Math.round(s.wake.dur))), mode: 3, tbri: 255 } } : null },
  ];
  return { cfgPatch, store };
}

/** Presets that belong to the schedule are not looks: hidden from lists. */
export const isSchedulePreset = (id: number) => id >= 240 && id <= 249;
