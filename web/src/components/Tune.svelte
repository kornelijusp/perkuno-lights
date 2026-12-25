<script lang="ts">
  // Everything about the running look that can be changed; only what this effect really uses (WLED /json/fxdata).
  import Icon from './Icon.svelte';
  import Slider from './Slider.svelte';
  import type { Device } from '../lib/device.svelte';
  import { PALETTES, fxControls, resolveEffects, sliderLabel } from '../lib/catalog';
  import { fromHex, percent, toHex, whiteOf } from '../lib/color';
  import { gradient } from '../lib/looks';
  import { lang, t } from '../lib/i18n';
  import { reveal } from '../lib/reveal';

  // `startFx`: the effect that ran when the window was opened. Some ready scenes use one that has no name of its own here.
  let { device, startFx }: { device: Device; startFx: number } = $props();

  const seg = $derived(device.seg);
  const white = $derived(whiteOf(seg?.col?.[0]));
  const fx = $derived(seg?.fx ?? 0);
  const effects = $derived(resolveEffects(device.effects, device.hasSound));
  const unnamed = $derived(startFx >= 0 && !effects.some((e) => e.id === startFx));
  const ctl = $derived(fxControls(device.fxdata[fx], fx));
  const palettes = $derived(
    PALETTES.map((p) => ({ ...p, id: device.palettes.indexOf(p.name) })).filter((p) => p.id >= 0),
  );
  const slots = $derived([0, 1, 2].filter((i) => ctl.colors[i]));
  // "!" in fxdata = WLED's own meaning of the slot; the second one is the background
  const slotName = (i: number) =>
    i === 0 ? t('colorMain') : i === 1 && ['!', 'Bg'].includes((device.fxdata[fx]?.split(';')[1]?.split(',')[1] ?? '').trim()) ? t('colorBack') : t('colorN', { n: i + 1 });
  const pct = (v: number, max: number) => `${Math.round((v / max) * 100)} %`;
  const bri = $derived(device.state?.bri ?? 128);
  const smooth = $derived((device.state?.transition ?? 7) > 0);
</script>

<section class="section" aria-labelledby="fx-h">
  <h2 id="fx-h">{t('movement')}</h2>
  <div class="strip" use:reveal>
    {#if unnamed}<button class="chip" data-fx="start" aria-pressed={fx === startFx} onclick={() => device.setEffect(startFx)}>{t('asBefore')}</button>{/if}
    {#each effects as e (e.id)}
      <button class="chip" data-fx={e.def.name} aria-pressed={fx === e.id} onclick={() => device.setEffect(e.id)}>
        <Icon name={e.def.icon} size={18} />{lang === 'lt' ? e.def.lt : e.def.en}
      </button>
    {/each}
  </div>
</section>

<section class="section sliders" aria-label={t('tune')}>
  <Slider name="bri" label={t('brightness')} value={bri} min={1} text={`${percent(bri)} %`} oninput={(v, final) => device.setBrightness(v, final)} />
  {#each ctl.sliders as s (s.key)}
    <Slider
      name={s.key}
      label={sliderLabel(s.label, lang)}
      value={Number(seg?.[s.key] ?? 128)}
      max={s.max}
      text={pct(Number(seg?.[s.key] ?? 128), s.max)}
      oninput={(v, final) => device.setSlider(s.key, v, final)}
    />
  {/each}
</section>

{#if slots.length}
  <section class="section" aria-labelledby="cols-h">
    <h2 id="cols-h">{slots.length > 1 ? t('colors') : t('color')}</h2>
    <div class="slots">
      {#each slots as i (i)}
        <label class="slot">
          <span class="well" style="background:{toHex(seg?.col?.[i])}"></span>
          <span>{slotName(i)}</span>
          <input type="color" data-slot={i} value={toHex(seg?.col?.[i])} onchange={(e) => device.setSlot(i, fromHex(e.currentTarget.value))} />
        </label>
      {/each}
    </div>
    <Slider
      name="white"
      warm
      label={t('white')}
      value={white ?? 50}
      max={100}
      text={white === null ? '' : white < 34 ? t('whiteWarm') : white > 66 ? t('whiteCool') : t('white').toLowerCase()}
      oninput={(v, final) => device.setWhite(v, final)}
    />
  </section>
{/if}

{#if ctl.usesPalette && palettes.length}
  <section class="section" aria-labelledby="pal-h">
    <h2 id="pal-h">{t('palette')}</h2>
    <div class="strip" use:reveal>
      {#each palettes as p (p.name)}
        <button class="pal" aria-pressed={seg?.pal === p.id} data-pal={p.name} onclick={() => device.setPalette(p.id)}>
          <span class="band" style="background:{p.stops.length ? gradient(p.stops).replace('135deg', '90deg') : toHex(seg?.col?.[0])}"></span>
          {lang === 'lt' ? p.lt : p.en}
        </button>
      {/each}
    </div>
  </section>
{/if}

<div class="grp">
  {#if fx !== 0}
    <div class="rw">
      <span class="nm">{t('reverse')}</span>
      <button class="switch" role="switch" data-sw="rev" aria-checked={!!seg?.rev} aria-label={t('reverse')} onclick={() => device.setReverse(!seg?.rev)}></button>
    </div>
  {/if}
  <div class="rw">
    <span class="nm">{t('smooth')}</span>
    <button class="switch" role="switch" data-sw="smooth" aria-checked={smooth} aria-label={t('smooth')} onclick={() => device.setSmooth(!smooth)}></button>
  </div>
</div>

<style>
  .sliders {
    gap: var(--s4);
  }
  .slots {
    display: flex;
    gap: var(--s5);
  }
  .slot {
    position: relative;
    min-width: 56px;
    display: grid;
    justify-items: center;
    gap: 6px;
    font-size: 0.84rem;
    color: var(--muted);
    cursor: pointer;
  }
  .well {
    width: 50px;
    height: 50px;
    border-radius: 50%;
    border: 1px solid var(--line);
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
    border-radius: 12px;
  }
  .pal {
    flex: none;
    min-width: 92px;
    min-height: 56px;
    padding: var(--s2) var(--s3);
    border-radius: 14px;
    border: 1px solid var(--line);
    background: var(--surface);
    display: grid;
    gap: 7px;
    text-align: left;
    align-content: center;
    font-size: 0.86rem;
    line-height: 1.2;
  }
  .pal[aria-pressed='true'] {
    border-color: var(--ink);
    box-shadow: inset 0 0 0 1px var(--ink);
    font-weight: 650;
  }
  .band {
    height: 7px;
    border-radius: 4px;
  }
</style>
