<script lang="ts">
  import Tile from './Tile.svelte';
  import type { Device } from '../lib/device.svelte';
  import { allItems, pickItems } from '../lib/looks';
  import { lang, t } from '../lib/i18n';

  let { device, onall }: { device: Device; onall: () => void } = $props();

  const items = $derived(pickItems(device.favs, allItems(device, lang)));
</script>

<section class="section" aria-labelledby="fav-h">
  <div class="section-head">
    <h2 id="fav-h">{t('favourites')}</h2>
    <button class="link-btn" data-act="all-scenes" onclick={onall}>{t('all')}</button>
  </div>
  {#if items.length}
    <div class="favs">
      {#each items as i (i.key)}<Tile item={i} active={device.look === i.key} small onclick={() => device.applyKey(i.key)} />{/each}
    </div>
  {:else}
    <p class="note">{t('favHint')}</p>
  {/if}
</section>

<style>
  .favs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--s2);
  }
</style>
