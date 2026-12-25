<script lang="ts">
  // Star for what shines now: the same button on the home screen and in the scenes tab.
  import Icon from './Icon.svelte';
  import type { Device } from '../lib/device.svelte';
  import { allItems } from '../lib/looks';
  import { lang, t } from '../lib/i18n';

  let { device, name }: { device: Device; name: string } = $props();

  // an effect that is on no list could not be shown among the favourites
  const known = $derived(allItems(device, lang).some((i) => i.key === device.look));
  const fav = $derived(device.isFav(device.look));
</script>

{#if known}
  <button class="icon-btn star" data-act="fav" aria-pressed={fav} aria-label={`${fav ? t('favRemove') : t('favAdd')}: ${name}`} onclick={() => device.toggleFav(device.look)}>
    <Icon name="star" size={22} fill={fav} />
  </button>
{/if}
