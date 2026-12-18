<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Device } from '../lib/device.svelte';
  import { t, duration } from '../lib/i18n';

  let { device }: { device: Device } = $props();

  const OPTIONS = [15, 30, 60, 120, 240];
  const nl = $derived(device.state?.nl);
  const active = $derived(!!nl?.on && !!device.state?.on);

  // WLED reports seconds left only when the state is sent; count down locally in between.
  let endAt = $state(0);
  let now = $state(Date.now());
  $effect(() => {
    if (active && nl) endAt = Date.now() + (nl.rem > 0 ? nl.rem : nl.dur * 60) * 1000;
  });
  $effect(() => {
    if (!active) return;
    const id = setInterval(() => (now = Date.now()), 15000);
    return () => clearInterval(id);
  });
  const leftMin = $derived(Math.max(1, Math.ceil((endAt - now) / 60000)));
</script>

<section class="section" aria-labelledby="timer-h">
  <div class="section-head">
    <h2 id="timer-h"><Icon name="timer" size={18} />{t('timer')}</h2>
    {#if active}<span class="left" role="status">{t('timerLeft', { t: duration(leftMin) })}</span>{/if}
  </div>
  <div class="list">
    {#each OPTIONS as m (m)}
      <button class="chip" aria-pressed={active && nl?.dur === m} onclick={() => device.setTimer(m)}>{duration(m)}</button>
    {/each}
    {#if active}
      <button class="chip ghost" onclick={() => device.setTimer(0)}>{t('keepOn')}</button>
    {/if}
  </div>
</section>

<style>
  .list {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  .left {
    font-size: 0.88rem;
    color: var(--muted);
    font-weight: 600;
  }
  .ghost {
    background: transparent;
    color: var(--accent);
  }
</style>
