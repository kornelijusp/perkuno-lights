<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Device } from '../lib/device.svelte';
  import { SWATCHES, toHex, fromHex, sameColor } from '../lib/color';
  import { colorVisible, parseFxData } from '../lib/catalog';
  import { t, type Key } from '../lib/i18n';

  let { device }: { device: Device } = $props();

  const current = $derived(device.seg?.col?.[0]);
  const fx = $derived(device.seg?.fx ?? 0);
  // Tick a colour only when the strip really shows it (not while a palette scene runs).
  const visible = $derived(colorVisible(fx, device.seg?.pal ?? 0, parseFxData(device.fxdata[fx], fx), device.palettes));
  const isSwatch = $derived(SWATCHES.some((s) => sameColor(s.rgb, current)));
</script>

<section class="section" aria-labelledby="color-h">
  <div class="section-head">
    <h2 id="color-h"><Icon name="drop" size={18} />{t('color')}</h2>
  </div>
  <div class="swatches">
    {#each SWATCHES as s (s.id)}
      {@const sel = visible && sameColor(s.rgb, current)}
      <button
        class="sw"
        style="--c:{toHex(s.rgb)}"
        aria-pressed={sel}
        aria-label={t(`sw_${s.id}` as Key)}
        title={t(`sw_${s.id}` as Key)}
        onclick={() => device.setColor(s.rgb)}
      >
        {#if sel}<Icon name="check" size={18} />{/if}
      </button>
    {/each}
    <label class="sw custom" class:sel={visible && !isSwatch} title={t('otherColor')}>
      <span class="visually-hidden">{t('otherColor')}</span>
      <input
        type="color"
        value={toHex(current)}
        onchange={(e) => device.setColor(fromHex(e.currentTarget.value))}
      />
      {#if visible && !isSwatch}<span class="cur" style="--c:{toHex(current)}"></span>{/if}
    </label>
  </div>
</section>

<style>
  .swatches {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(48px, 1fr));
    gap: var(--s3) var(--s2);
    justify-items: center;
  }
  .sw {
    position: relative;
    width: 46px;
    height: 46px;
    border-radius: 50%;
    background: var(--c);
    display: grid;
    place-items: center;
    color: #111;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.15);
  }
  .sw[aria-pressed='true'],
  .custom.sel {
    box-shadow:
      0 0 0 3px var(--surface),
      0 0 0 5.5px var(--text);
  }
  .custom {
    background: conic-gradient(#ff3b3b, #ffd23b, #3bff6b, #3bd8ff, #4b5bff, #ff3bd5, #ff3b3b);
    cursor: pointer;
    overflow: hidden;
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
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .cur {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--c);
    border: 2px solid #fff;
    pointer-events: none;
  }
</style>
