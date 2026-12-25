<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Device } from '../lib/device.svelte';
  import { SWATCHES, toHex, fromHex, sameColor } from '../lib/color';
  import { colorVisible, parseFxData } from '../lib/catalog';
  import { t, type Key } from '../lib/i18n';

  let { device }: { device: Device } = $props();

  // One row; the other colours are under "+" and in the scene group "single colours".
  const ROW = ['warm', 'white', 'red', 'gold', 'green', 'blue'];
  const row = SWATCHES.filter((s) => ROW.includes(s.id));

  const current = $derived(device.seg?.col?.[0]);
  const fx = $derived(device.seg?.fx ?? 0);
  // Mark a colour only when the strip really shows it (not while a palette scene runs).
  const visible = $derived(colorVisible(fx, device.seg?.pal ?? 0, parseFxData(device.fxdata[fx], fx), device.palettes));
  const isSwatch = $derived(row.some((s) => sameColor(s.rgb, current)));
</script>

<section class="section" aria-labelledby="color-h">
  <div class="section-head">
    <h2 id="color-h">{t('color')}</h2>
  </div>
  <div class="swatches">
    {#each row as s (s.id)}
      <button
        class="sw"
        style="--c:{toHex(s.rgb)}"
        aria-pressed={visible && sameColor(s.rgb, current)}
        aria-label={t(`sw_${s.id}` as Key)}
        title={t(`sw_${s.id}` as Key)}
        onclick={() => device.setColor(s.rgb)}
      ></button>
    {/each}
    <label class="sw custom" class:sel={visible && !isSwatch} style="--c:{visible && !isSwatch ? toHex(current) : 'transparent'}" title={t('otherColor')}>
      <span class="visually-hidden">{t('otherColor')}</span>
      <input type="color" value={toHex(current)} onchange={(e) => device.setColor(fromHex(e.currentTarget.value))} />
      {#if !(visible && !isSwatch)}<Icon name="plus" size={18} />{/if}
    </label>
  </div>
</section>

<style>
  .swatches {
    display: flex;
    justify-content: space-between;
    margin: 0 -4px; /* the visible circle is smaller than the touch area */
  }
  .sw {
    position: relative;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    display: grid;
    place-items: center;
  }
  /* The visible swatch is smaller than the 44 px touch target. */
  .sw::before {
    content: '';
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: var(--c);
    border: 1px solid rgba(0, 0, 0, 0.1);
    grid-area: 1 / 1;
  }
  .sw[aria-pressed='true']::before,
  .custom.sel::before {
    box-shadow:
      0 0 0 3px var(--bg),
      0 0 0 4.5px var(--ink);
  }
  .custom {
    cursor: pointer;
    color: var(--muted);
  }
  .custom::before {
    border: 1px dashed var(--muted);
  }
  .custom.sel::before {
    border-style: solid;
  }
  .custom :global(svg) {
    grid-area: 1 / 1;
  }
  .custom input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
    border: 0;
    padding: 0;
  }
  .custom:focus-within {
    outline: 2px solid var(--ink);
    outline-offset: 2px;
  }
</style>
