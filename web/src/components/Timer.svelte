<script lang="ts">
  import type { Device } from '../lib/device.svelte';
  import { t, duration } from '../lib/i18n';

  let { device }: { device: Device } = $props();

  const OPTIONS = [30, 60, 120, 240];
  const nl = $derived(device.state?.nl);
  const active = $derived(!!nl?.on && !!device.state?.on);

  // WLED reports seconds left only when the state is sent; count down locally in between.
  let now = $state(Date.now());
  $effect(() => {
    if (!active) return;
    void device.timerEnd; // set again: count from this moment, not from the last tick
    now = Date.now();
    const id = setInterval(() => (now = Date.now()), 15000);
    return () => clearInterval(id);
  });
  const leftMin = $derived(Math.max(1, Math.ceil((device.timerEnd - now) / 60000 - 0.05)));
</script>

<section class="section" aria-labelledby="timer-h">
  <div class="section-head">
    <h2 id="timer-h">{t('timer')}</h2>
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
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--s2);
  }
  .list .chip {
    padding: 0 4px;
  }
  .ghost {
    grid-column: 1 / -1;
  }
  .left {
    font-size: 0.88rem;
    color: var(--muted);
  }
</style>
