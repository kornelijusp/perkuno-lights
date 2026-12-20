<script lang="ts">
  import Icon from './Icon.svelte';
  import Slider from './Slider.svelte';
  import SaveDialog from './SaveDialog.svelte';
  import type { Device } from '../lib/device.svelte';
  import { PALETTES, freePresetId, fxControls, sliderLabel } from '../lib/catalog';
  import { fromHex, toHex } from '../lib/color';
  import { gradient } from '../lib/looks';
  import { lang, t } from '../lib/i18n';

  // `embedded`: inside the scene editor – no title, no own save/reset buttons
  let { device, lookName, embedded = false }: { device: Device; lookName: string; embedded?: boolean } = $props();

  let saver: ReturnType<typeof SaveDialog> | undefined = $state();
  let white = $state(50);

  const seg = $derived(device.seg);
  const fx = $derived(seg?.fx ?? 0);
  // Only the controls this effect really uses (from WLED /json/fxdata).
  const ctl = $derived(fxControls(device.fxdata[fx], fx));
  const palettes = $derived(
    PALETTES.map((p) => ({ ...p, id: device.palettes.indexOf(p.name) })).filter((p) => p.id >= 0),
  );
  const slots = $derived([0, 1, 2].filter((i) => ctl.colors[i]));
  const ICONS: Record<string, string> = { sx: 'gauge', ix: 'pulse', c1: 'sliders', c2: 'sliders', c3: 'sliders' };
  const pct = (v: number, max: number) => `${Math.round((v / max) * 100)} %`;
  const smooth = $derived((device.state?.transition ?? 7) > 0);
  const canSave = $derived(freePresetId(device.presets) > 0);
</script>

{#if !embedded}
  <header class="head">
    <p class="eyebrow">{t('tune')}</p>
    <p class="title">{lookName}</p>
  </header>
{/if}

{#if ctl.sliders.length}
  <section class="section sliders" aria-label={t('tune')}>
    {#each ctl.sliders as s (s.key)}
      <Slider
        icon={ICONS[s.key]}
        name={s.key}
        label={sliderLabel(s.label, lang)}
        value={Number(seg?.[s.key] ?? 128)}
        max={s.max}
        text={pct(Number(seg?.[s.key] ?? 128), s.max)}
        oninput={(v, final) => device.setSlider(s.key, v, final)}
      />
    {/each}
  </section>
{/if}

{#if slots.length}
  <section class="section" aria-labelledby="cols-h">
    <div class="section-head"><h2 id="cols-h">{slots.length > 1 ? t('colors') : t('color')}</h2></div>
    <div class="slots">
      {#each slots as i (i)}
        <label class="slot">
          <span class="well" style="background:{toHex(seg?.col?.[i])}"></span>
          <span class="visually-hidden">{t('colorN', { n: i + 1 })}</span>
          <span class="n" aria-hidden="true">{i + 1}</span>
          <input type="color" data-slot={i} value={toHex(seg?.col?.[i])} onchange={(e) => device.setSlot(i, fromHex(e.currentTarget.value))} />
        </label>
      {/each}
    </div>
    <Slider
      icon="thermo"
      name="white"
      warm
      label={t('white')}
      value={white}
      max={100}
      text={white < 34 ? t('whiteWarm') : white > 66 ? t('whiteCool') : t('white').toLowerCase()}
      oninput={(v, final) => ((white = v), device.setWhite(v, final))}
    />
  </section>
{/if}

{#if ctl.usesPalette && palettes.length}
  <section class="section" aria-labelledby="pal-h">
    <div class="section-head"><h2 id="pal-h">{t('palette')}</h2></div>
    <div class="pals">
      {#each palettes as p (p.name)}
        <button class="pal" aria-pressed={seg?.pal === p.id} data-pal={p.name} onclick={() => device.setPalette(p.id)}>
          <span class="bar" style="background:{p.stops.length ? gradient(p.stops).replace('135deg', '90deg') : toHex(seg?.col?.[0])}"></span>
          <span class="pn">{lang === 'lt' ? p.lt : p.en}</span>
        </button>
      {/each}
    </div>
  </section>
{/if}

<section class="section rows">
  {#if fx !== 0}
    <div class="row">
      <Icon name="swap" size={20} /><span class="rl">{t('reverse')}</span>
      <button class="switch" role="switch" data-sw="rev" aria-checked={!!seg?.rev} aria-label={t('reverse')} onclick={() => device.setReverse(!seg?.rev)}></button>
    </div>
  {/if}
  <div class="row">
    <Icon name="blend" size={20} /><span class="rl">{t('smooth')}</span>
    <button class="switch" role="switch" data-sw="smooth" aria-checked={smooth} aria-label={t('smooth')} onclick={() => device.setSmooth(!smooth)}></button>
  </div>
</section>

{#if !embedded}
<div class="actions">
  <button class="chip" data-act="reset" onclick={() => device.resetLook()}><Icon name="undo" size={18} />{t('reset')}</button>
  {#if canSave}
    <button class="chip primary" data-act="savefav" onclick={() => saver?.open(true)}><Icon name="star" size={18} />{t('saveFav')}</button>
  {/if}
</div>

{/if}

<SaveDialog bind:this={saver} {device} />

<style>
  .head {
    padding-top: var(--s2);
  }
  .eyebrow {
    margin: 0;
    font-size: 0.74rem;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .title {
    margin: var(--s1) 0 0;
    font-size: 2rem;
    font-weight: 300;
    letter-spacing: -0.02em;
    line-height: 1.1;
    overflow-wrap: anywhere;
  }
  .sliders {
    gap: var(--s4);
  }
  .slots {
    display: flex;
    gap: var(--s3);
  }
  .slot {
    position: relative;
    width: 56px;
    height: 56px;
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .well {
    width: 48px;
    height: 48px;
    border-radius: 50%;
    border: 1px solid var(--line);
    grid-area: 1 / 1;
  }
  .n {
    grid-area: 1 / 1;
    font-size: 0.75rem;
    font-weight: 650;
    color: #fff;
    mix-blend-mode: difference;
  }
  .slot input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
    border: 0;
    padding: 0;
  }
  .slot:focus-within {
    outline: 2px solid var(--ink);
    outline-offset: 2px;
    border-radius: 50%;
  }
  .pals {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: var(--s2);
  }
  .pal {
    min-height: 56px;
    padding: var(--s2) var(--s3);
    border-radius: var(--r-s);
    border: 1px solid var(--line);
    background: var(--surface);
    display: grid;
    gap: 6px;
    text-align: left;
    align-content: center;
  }
  .pal[aria-pressed='true'] {
    border-color: var(--ink);
    box-shadow: inset 0 0 0 0.5px var(--ink);
  }
  .bar {
    height: 6px;
    border-radius: 3px;
  }
  .pn {
    font-size: 0.82rem;
    line-height: 1.2;
    overflow-wrap: anywhere;
  }
  .pal[aria-pressed='true'] .pn {
    font-weight: 650;
  }
  .rows {
    gap: 0;
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--s3);
    min-height: 56px;
    border-bottom: 1px solid var(--line);
  }
  .rl {
    flex: 1;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  .actions .chip {
    flex: 1 1 auto;
  }
</style>
