<script lang="ts">
  // A scene on a tile: a few small lights in its colours.
  import { lampColors } from '../lib/looks';

  let { stops, n = 5 }: { stops: string[]; n?: number } = $props();
  const colors = $derived(lampColors(stops, n));
</script>

<span class="lamps" aria-hidden="true">{#each colors as c, i (i)}<i style="--c:{c};--g:{c}66"></i>{/each}</span>

<style>
  .lamps {
    display: flex;
    gap: 10px;
    padding: 4px 3px;
  }
  i {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--c);
    box-shadow:
      0 0 7px 2px var(--g),
      0 0 0 1px rgba(0, 0, 0, 0.1);
  }
</style>
