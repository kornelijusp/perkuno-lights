<script lang="ts">
  // Everything about time. The schedule runs on the decoration itself (WLED timers), so it works with the phone switched
  // off. Needs fw 0.7.1+ (shown only then). A change is saved by itself a moment after the last touch.
  import { onDestroy, onMount } from 'svelte';
  import Timer from './Timer.svelte';
  import type { Device } from '../lib/device.svelte';
  import { DEFAULT, readSchedule, writeSchedule, type Schedule } from '../lib/schedule';
  import { duration, lang, t } from '../lib/i18n';

  let { device }: { device: Device } = $props();

  let s = $state<Schedule>(structuredClone(DEFAULT));
  let cfg: Parameters<typeof writeSchedule>[0] = {};
  // the timers of this decoration must be known before anything is saved: the whole list is written back
  let load = $state<'loading' | 'ready' | 'failed'>('loading');
  const loaded = $derived(load === 'ready');
  let msg = $state<'saving' | 'saved' | 'failed' | null>(null);

  const DAYS = lang === 'lt' ? ['Pr', 'An', 'Tr', 'Kt', 'Pn', 'Št', 'Sk'] : ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  const OFFSETS = [-60, -30, -15, 0, 15, 30, 60];
  const DURS = [15, 30, 45, 60];
  // a value set elsewhere stays selectable
  const offsets = $derived([...new Set([...OFFSETS, s.sunsetOn.offset])].sort((a, b) => a - b));
  const durs = $derived([...new Set([...DURS, s.wake.dur])].sort((a, b) => a - b));
  const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  const parse = (v: string) => {
    const [h, m] = v.split(':').map(Number);
    return { h: Math.min(23, h || 0), m: Math.min(59, m || 0) };
  };
  const sunset = (o: number) => (o === 0 ? t('scAtSunset') : t(o < 0 ? 'scBefore' : 'scAfter', { t: duration(Math.abs(o)) }));

  /** What will happen, in one sentence. */
  const summary = $derived.by(() => {
    const parts = [
      ...(s.sunsetOn.en ? [t('scSumOn', { t: sunset(s.sunsetOn.offset).toLowerCase() })] : []),
      ...(s.offAt.en ? [t('scSumOff', { t: hhmm(s.offAt.h, s.offAt.m) })] : []),
      ...(s.wake.en && s.wake.days ? [t('scSumWake', { t: hhmm(s.wake.h, s.wake.m) })] : []),
    ];
    if (!parts.length) return t('scSumNone');
    const line = parts.join(', ');
    return line[0].toUpperCase() + line.slice(1) + '.';
  });

  async function read() {
    load = 'loading';
    const c = await device.getCfg();
    if (!c || !(await device.loadPresets())) return void (load = 'failed');
    cfg = c;
    s = readSchedule(cfg, device.presets as never);
    load = 'ready';
  }
  onMount(() => void read());

  let timer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  let running = false;
  function change(fn: () => void) {
    fn();
    dirty = true;
    msg = 'saving';
    clearTimeout(timer);
    timer = setTimeout(save, 1200); // several touches in a row are one write to the decoration
  }

  async function save() {
    clearTimeout(timer);
    if (running) return; // the running one looks at `dirty` again when it ends
    running = true;
    let ok = true;
    while (dirty && ok) {
      dirty = false;
      const want = $state.snapshot(s) as Schedule;
      // read again: another phone or WLED's own page may have changed the timers since this screen was opened
      const now = await device.getCfg();
      ok = false;
      if (now) {
        const { cfgPatch, store } = writeSchedule((cfg = now), want, lang);
        ok = await device.saveSchedule(cfgPatch, store);
      }
      if (!ok) dirty = true; // "Try again" sends it once more
    }
    running = false;
    msg = ok ? 'saved' : 'failed';
  }
  onDestroy(() => {
    if (dirty && msg !== 'failed') void save(); // left the screen right after a change
  });
</script>

{#if load === 'failed'}
  <div class="failed">
    <p class="note" role="alert">{t('scLoadFailed')}</p>
    <button class="chip" data-act="sc-retry" onclick={read}>{t('retry')}</button>
  </div>
{:else}
  <p class="sum" data-sum>{loaded ? summary : t('loading')}</p>
{/if}

<Timer {device} />

<section class="section sched" aria-labelledby="sched-h" data-schedule={load}>
  <h2 id="sched-h">{t('scDaily')}</h2>
  <div class="grp">
    <div class="rw sunset">
      <span class="nm fix">{t('turnOn')}</span>
      {#if s.sunsetOn.en}
        <select data-field="sc-offset" aria-label={t('scSunset')} value={s.sunsetOn.offset} onchange={(e) => change(() => (s.sunsetOn.offset = Number(e.currentTarget.value)))}>
          {#each offsets as o (o)}<option value={o}>{sunset(o)}</option>{/each}
        </select>
      {/if}
      <button class="switch" role="switch" data-sw="sc-sunset" aria-checked={s.sunsetOn.en} aria-label={t('scSunset')} disabled={!loaded} onclick={() => change(() => (s.sunsetOn.en = !s.sunsetOn.en))}></button>
    </div>
    <div class="rw">
      <span class="nm fix">{t('turnOff')}</span>
      {#if s.offAt.en}<input type="time" aria-label={t('turnOff')} value={hhmm(s.offAt.h, s.offAt.m)} onchange={(e) => change(() => Object.assign(s.offAt, parse(e.currentTarget.value)))} />{/if}
      <button class="switch" role="switch" data-sw="sc-off" aria-checked={s.offAt.en} aria-label={t('turnOff')} disabled={!loaded} onclick={() => change(() => (s.offAt.en = !s.offAt.en))}></button>
    </div>
  </div>
</section>

<section class="section sched" aria-labelledby="wake-h">
  <h2 id="wake-h">{t('scWake')}</h2>
  <div class="grp">
    <div class="rw">
      <span class="nm" class:fix={s.wake.en}>{t('scFull')}{#if !s.wake.en}<small>{t('scWakeHint')}</small>{/if}</span>
      {#if s.wake.en}<input type="time" aria-label={t('scWake')} value={hhmm(s.wake.h, s.wake.m)} onchange={(e) => change(() => Object.assign(s.wake, parse(e.currentTarget.value)))} />{/if}
      <button class="switch" role="switch" data-sw="sc-wake" aria-checked={s.wake.en} aria-label={t('scWake')} disabled={!loaded} onclick={() => change(() => (s.wake.en = !s.wake.en))}></button>
    </div>
    {#if s.wake.en}
      <div class="rw days" role="group" aria-label={t('scDays')}>
        {#each DAYS as d, i (i)}
          <button class="day" data-day={i} aria-pressed={!!(s.wake.days & (1 << i))} onclick={() => change(() => (s.wake.days ^= 1 << i))}><span>{d}</span></button>
        {/each}
      </div>
      <div class="rw">
        <span class="nm fix">{t('scDur')}</span>
        <select data-field="sc-dur" aria-label={t('scDur')} value={s.wake.dur} onchange={(e) => change(() => (s.wake.dur = Number(e.currentTarget.value)))}>
          {#each durs as d (d)}<option value={d}>{t('min', { n: d })}</option>{/each}
        </select>
      </div>
    {/if}
  </div>
  <div class="state">
    <p class="note" role="status" data-sc-msg={msg}>{msg === 'saving' ? t('scSaving') : msg === 'saved' ? t('scSaved') : msg === 'failed' ? t('scFailed') : t('scNote')}</p>
    {#if msg === 'failed'}<button class="chip" data-act="sc-save" onclick={() => ((msg = 'saving'), void save())}>{t('retry')}</button>{/if}
  </div>
</section>

<style>
  .sum {
    margin: 0;
    font-size: 1.3rem;
    font-weight: 300;
    line-height: 1.35;
  }
  .failed,
  .state {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s3);
  }
  .rw .fix {
    flex: 1 0 auto; /* the word stays whole, the field beside it gets narrower */
  }
  @media (max-width: 379px) {
    .sunset {
      flex-wrap: wrap;
      justify-content: space-between;
    }
    .sunset select {
      order: 1; /* a line of its own: the longest choice does not fit beside the switch */
      width: 100%;
    }
  }
  input[type='time'],
  select {
    min-height: 44px;
    min-width: 0;
    max-width: 100%;
    border: 0;
    border-radius: 12px;
    background: var(--soft);
    color: var(--text);
    font: inherit;
    font-size: 0.94rem;
    padding: 0 10px;
  }
  .days {
    justify-content: space-between;
    gap: 0;
  }
  .day {
    flex: 1;
    max-width: 48px;
    min-height: 44px;
    display: grid;
    place-items: center;
  }
  .day span {
    width: 38px;
    height: 38px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    border: 1px solid var(--line);
    font-size: 0.86rem;
  }
  .day[aria-pressed='true'] span {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--ink-on);
  }
</style>
