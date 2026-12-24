<script lang="ts">
  // The decoration's own schedule: on at sunset, off at a time, wake-up light. It runs on the decoration (WLED timers),
  // so it works with the phone switched off. Needs fw 0.7.1+ (shown only then).
  import { onMount } from 'svelte';
  import type { Device } from '../lib/device.svelte';
  import { DEFAULT, readSchedule, writeSchedule, type Schedule } from '../lib/schedule';
  import { lang, t } from '../lib/i18n';

  let { device }: { device: Device } = $props();

  let s = $state<Schedule>(structuredClone(DEFAULT));
  let cfg: Parameters<typeof writeSchedule>[0] = {};
  // the timers of this decoration must be known before anything is saved: the whole list is written back
  let load = $state<'loading' | 'ready' | 'failed'>('loading');
  const loaded = $derived(load === 'ready');
  let busy = $state(false);
  let msg = $state<'saved' | 'failed' | null>(null);
  let dirty = $state(false);

  const DAYS = ['Pr', 'An', 'Tr', 'Kt', 'Pn', 'Št', 'Sk'];
  const DAYS_EN = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  const OFFSETS = [-60, -30, -15, 0, 15, 30, 60];
  const DURS = [15, 30, 45, 60];
  const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  const parse = (v: string) => {
    const [h, m] = v.split(':').map(Number);
    return { h: Math.min(23, h || 0), m: Math.min(59, m || 0) };
  };

  async function read() {
    load = 'loading';
    const c = await device.getCfg();
    if (!c || !(await device.loadPresets())) return void (load = 'failed');
    cfg = c;
    s = readSchedule(cfg, device.presets as never);
    load = 'ready';
  }
  onMount(() => void read());

  function change(fn: () => void) {
    fn();
    dirty = true;
    msg = null;
  }

  async function save() {
    busy = true;
    // read again: another phone or WLED's own page may have changed the timers since this screen was opened
    const now = await device.getCfg();
    let ok = false;
    if (now) {
      cfg = now;
      const { cfgPatch, store } = writeSchedule(cfg, s, lang);
      ok = await device.saveSchedule(cfgPatch, store);
    }
    if (ok) {
      cfg = (await device.getCfg()) ?? cfg;
      dirty = false;
    }
    msg = ok ? 'saved' : 'failed';
    busy = false;
  }
</script>

<section class="section sched" aria-labelledby="sched-h" data-schedule={load}>
  <div class="section-head"><h2 id="sched-h">{t('scTitle')}</h2></div>
  {#if load === 'failed'}
    <div class="foot">
      <p class="note" role="alert">{t('scLoadFailed')}</p>
      <button class="chip" data-act="sc-retry" onclick={read}>{t('retry')}</button>
    </div>
  {/if}

  <div class="row">
    <span class="nm">{t('scSunset')}<small>{t('scSunsetHint')}</small></span>
    <button class="switch" role="switch" data-sw="sc-sunset" aria-checked={s.sunsetOn.en} aria-label={t('scSunset')} disabled={!loaded} onclick={() => change(() => (s.sunsetOn.en = !s.sunsetOn.en))}></button>
  </div>
  {#if s.sunsetOn.en}
    <div class="opts">
      {#each OFFSETS as o (o)}
        <button class="chip" aria-pressed={s.sunsetOn.offset === o} onclick={() => change(() => (s.sunsetOn.offset = o))}>{o === 0 ? t('scAtSunset') : (o > 0 ? '+' : '−') + Math.abs(o) + ' min'}</button>
      {/each}
    </div>
  {/if}

  <div class="row">
    <span class="nm">{t('scOff')}</span>
    {#if s.offAt.en}<input type="time" aria-label={t('scOff')} value={hhmm(s.offAt.h, s.offAt.m)} onchange={(e) => change(() => Object.assign(s.offAt, parse(e.currentTarget.value)))} />{/if}
    <button class="switch" role="switch" data-sw="sc-off" aria-checked={s.offAt.en} aria-label={t('scOff')} disabled={!loaded} onclick={() => change(() => (s.offAt.en = !s.offAt.en))}></button>
  </div>

  <div class="row">
    <span class="nm">{t('scWake')}<small>{t('scWakeHint')}</small></span>
    {#if s.wake.en}<input type="time" aria-label={t('scWake')} value={hhmm(s.wake.h, s.wake.m)} onchange={(e) => change(() => Object.assign(s.wake, parse(e.currentTarget.value)))} />{/if}
    <button class="switch" role="switch" data-sw="sc-wake" aria-checked={s.wake.en} aria-label={t('scWake')} disabled={!loaded} onclick={() => change(() => (s.wake.en = !s.wake.en))}></button>
  </div>
  {#if s.wake.en}
    <div class="opts" role="group" aria-label={t('scDays')}>
      {#each lang === 'lt' ? DAYS : DAYS_EN as d, i (i)}
        <button class="chip day" data-day={i} aria-pressed={!!(s.wake.days & (1 << i))} onclick={() => change(() => (s.wake.days ^= 1 << i))}>{d}</button>
      {/each}
    </div>
    <div class="opts" role="group" aria-label={t('scDur')}>
      {#each DURS as d (d)}
        <button class="chip" aria-pressed={s.wake.dur === d} onclick={() => change(() => (s.wake.dur = d))}>{t('scDurN', { n: d })}</button>
      {/each}
    </div>
  {/if}

  {#if dirty || msg}
    <div class="foot">
      {#if dirty}<button class="chip primary" data-act="sc-save" disabled={busy} onclick={save}>{t('scSave')}</button>{/if}
      {#if msg}<p class="note" role="status" data-sc-msg={msg}>{msg === 'saved' ? t('scSaved') : t('scFailed')}</p>{/if}
    </div>
  {/if}
  <p class="note">{t('scNote')}</p>
</section>

<style>
  .sched {
    display: grid;
    gap: var(--s2);
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--s3);
    min-height: 52px;
    border-bottom: 1px solid var(--line);
  }
  .nm {
    flex: 1;
    display: grid;
  }
  small,
  .note {
    color: var(--muted);
    font-size: 0.84rem;
    margin: 0;
  }
  .opts {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
    padding: var(--s2) 0;
  }
  .day {
    min-width: 44px;
    justify-content: center;
  }
  input[type='time'] {
    min-height: 44px;
    border: 1px solid var(--line);
    border-radius: var(--r-s);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    padding: 0 var(--s2);
  }
  .foot {
    display: flex;
    align-items: center;
    gap: var(--s3);
    padding-top: var(--s2);
  }
</style>
