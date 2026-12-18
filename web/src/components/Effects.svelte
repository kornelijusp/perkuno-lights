<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Device } from '../lib/device.svelte';
  import { resolveEffects, parseFxData } from '../lib/catalog';
  import { lang, t } from '../lib/i18n';

  let { device }: { device: Device } = $props();

  const all = $derived(resolveEffects(device.effects, device.hasSound));
  const plain = $derived(all.filter((e) => !e.def.sound));
  const sound = $derived(all.filter((e) => e.def.sound));
  const fx = $derived(device.seg?.fx ?? 0);
  const sx = $derived(device.seg?.sx ?? 128);
  const meta = $derived(parseFxData(device.fxdata[fx], fx));
  const FIRST = 8;
  let open = $state(false);
  let expanded = $state(false);
  // Keep the list long when the running effect is one of the hidden ones.
  const shown = $derived(
    expanded || plain.slice(FIRST).some((e) => e.id === fx) ? plain : plain.slice(0, FIRST),
  );
  const label = (e: { def: { lt: string; en: string } }) => (lang === 'lt' ? e.def.lt : e.def.en);
  const current = $derived.by(() => {
    const e = all.find((x) => x.id === fx);
    return e ? label(e) : (device.effects[fx] ?? '');
  });
</script>

<section class="section" aria-labelledby="fx-h">
  <h2 id="fx-h" class="disclosure">
    <button aria-expanded={open} aria-controls="fx-list" onclick={() => (open = !open)}>
      <span class="ttl"><Icon name="wand" size={18} />{t('effect')}</span>
      <span class="cur">{current}<span class="chev" class:up={open}><Icon name="chevron" size={18} /></span></span>
    </button>
  </h2>
  {#if open}
    <div id="fx-list" class="body">
      <div class="list">
        {#each shown as e (e.id)}
          <button class="chip" aria-pressed={fx === e.id} onclick={() => device.setEffect(e.id)}>{label(e)}</button>
        {/each}
        {#if plain.length > FIRST && shown.length === FIRST}
          <button class="chip ghost" onclick={() => (expanded = true)}>{t('more')}</button>
        {/if}
      </div>
      {#if sound.length}
        <h3><Icon name="music" size={16} />{t('music')}</h3>
        <div class="list">
          {#each sound as e (e.id)}
            <button class="chip" aria-pressed={fx === e.id} onclick={() => device.setEffect(e.id)}>{label(e)}</button>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
  {#if meta.hasSpeed && fx !== 0}
    <label class="speed">
      <span class="speed-head">{t('speed')}</span>
      <input
        class="pill-range thin"
        type="range"
        min="0"
        max="255"
        value={sx}
        style="--p:{(sx / 255) * 100}%"
        aria-valuetext={`${Math.round((sx / 255) * 100)} %`}
        oninput={(e) => device.setSpeed(+e.currentTarget.value)}
        onchange={(e) => device.setSpeed(+e.currentTarget.value, true)}
      />
      <span class="ends" aria-hidden="true"><span>{t('slow')}</span><span>{t('fast')}</span></span>
    </label>
  {/if}
</section>

<style>
  .disclosure button {
    width: 100%;
    min-height: 44px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2);
    text-align: left;
    border-radius: var(--r-s);
  }
  .ttl {
    display: inline-flex;
    align-items: center;
    gap: var(--s2);
  }
  .cur {
    display: inline-flex;
    align-items: center;
    gap: var(--s1);
    color: var(--muted);
    font-weight: 600;
    font-size: 0.9rem;
  }
  .chev {
    display: flex;
    transition: transform 0.2s ease;
  }
  .chev.up {
    transform: rotate(180deg);
  }
  .body {
    display: grid;
    gap: var(--s3);
  }
  .list {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  .ghost {
    background: transparent;
    color: var(--accent);
  }
  h3 {
    margin: var(--s1) 0 0;
    font-size: 0.85rem;
    font-weight: 650;
    color: var(--muted);
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  .speed {
    display: grid;
    gap: var(--s2);
  }
  .speed-head {
    font-size: 0.9rem;
    font-weight: 600;
  }
  .thin {
    height: 40px;
    border-radius: 12px;
  }
  .ends {
    display: flex;
    justify-content: space-between;
    font-size: 0.8rem;
    color: var(--muted);
  }
</style>
