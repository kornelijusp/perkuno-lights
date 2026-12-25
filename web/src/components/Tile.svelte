<script lang="ts">
  // One look to switch on: its lights and its name.
  import Icon from './Icon.svelte';
  import Lamps from './Lamps.svelte';
  import type { LookItem } from '../lib/looks';
  import { t } from '../lib/i18n';

  let { item, active, fav = false, small = false, onclick }: { item: LookItem; active: boolean; fav?: boolean; small?: boolean; onclick: () => void } = $props();
</script>

<button class="tile" class:small data-look={item.key} aria-pressed={active} {onclick}>
  <Lamps stops={item.stops} n={small ? 4 : 5} />
  {#if fav}<span class="mark"><Icon name="star" size={15} fill /></span>{/if}
  <span class="nm">{item.name}</span>
  {#if item.note}<small>{item.note === 'music' ? t('music') : t('playlist')}</small>{/if}
</button>

<style>
  .tile {
    position: relative;
    width: 100%;
    min-width: 0;
    min-height: 86px;
    padding: var(--s3) var(--s3) 11px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: var(--s2);
    text-align: left;
    border-radius: 18px;
    border: 1px solid var(--line);
    background: var(--surface);
  }
  .small {
    padding-left: 10px;
    padding-right: 8px;
  }
  .tile[aria-pressed='true'] {
    border-color: var(--ink);
    box-shadow: inset 0 0 0 1px var(--ink);
  }
  .nm {
    font-size: 0.92rem;
    line-height: 1.2;
    overflow-wrap: break-word;
    hyphens: auto;
  }
  .small .nm {
    font-size: 0.86rem;
  }
  .tile[aria-pressed='true'] .nm {
    font-weight: 650;
  }
  .mark {
    position: absolute;
    top: 11px;
    right: 11px;
    color: var(--clay);
  }
  small {
    color: var(--muted);
    font-size: 0.78rem;
  }
</style>
