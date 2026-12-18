<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Device } from '../lib/device.svelte';
  import { effectItems, gradient, pickItems, presetItems, sceneItems } from '../lib/looks';
  import { lang, t } from '../lib/i18n';

  let { device, onall }: { device: Device; onall: () => void } = $props();

  const items = $derived(
    pickItems(device.favs, [
      ...sceneItems(device.effects, device.hasSound, lang),
      ...effectItems(device.effects, device.hasSound, lang),
      ...presetItems(device.presets),
    ]),
  );
</script>

<section class="section" aria-labelledby="fav-h">
  <div class="section-head">
    <h2 id="fav-h">{t('favourites')}</h2>
    <button class="link-btn" onclick={onall}>{t('all')}</button>
  </div>
  {#if items.length}
    <div class="favs">
      {#each items as i (i.key)}
        <button class="fav" aria-pressed={device.look === i.key} onclick={() => device.applyKey(i.key)}>
          <span class="top">
            <Icon name={i.icon} size={20} />
            {#if i.stops.length}<span class="dot" style="background:{gradient(i.stops)}"></span>{/if}
          </span>
          <span class="nm">{i.name}</span>
        </button>
      {/each}
    </div>
  {:else}
    <p class="hint">{t('favHint')}</p>
  {/if}
</section>

<style>
  .favs {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: var(--s2);
  }
  .fav {
    min-height: 92px;
    border-radius: var(--r-m);
    background: var(--surface);
    border: 1px solid var(--line);
    padding: var(--s3) 10px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: var(--s3);
    text-align: left;
  }
  .fav[aria-pressed='true'] {
    border-color: var(--ink);
    box-shadow: inset 0 0 0 0.5px var(--ink);
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .nm {
    font-size: 0.84rem;
    line-height: 1.25;
    overflow-wrap: break-word;
    hyphens: auto;
  }
  .fav[aria-pressed='true'] .nm {
    font-weight: 650;
  }
  .hint {
    margin: 0;
    color: var(--muted);
    font-size: 0.9rem;
  }
</style>
