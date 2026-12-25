<script lang="ts">
  import Icon from './Icon.svelte';
  import Slider from './Slider.svelte';
  import Lights from './Lights.svelte';
  import StarButton from './StarButton.svelte';
  import type { Device } from '../lib/device.svelte';
  import { percent } from '../lib/color';
  import { t } from '../lib/i18n';

  let { device, lookName, stops, ontune }: { device: Device; lookName: string; stops: string[]; ontune: () => void } = $props();

  const on = $derived(!!device.state?.on);
  const bri = $derived(device.state?.bri ?? 128);
  const p = $derived(percent(bri));
</script>

<section class="hero" aria-label={device.name}>
  <!-- The only colour on the screen: what the decoration is doing now. -->
  <Lights {on} {bri} {stops} fx={device.seg ? device.effects[device.seg.fx] : undefined} speed={device.seg?.sx ?? 128} count={device.info?.leds.count ?? 10} />
  <div class="now">
    <p class="look" class:off={!on}>{lookName}</p>
    <StarButton {device} name={lookName} />
    <button class="chip" data-act="tune" aria-haspopup="dialog" onclick={ontune}><Icon name="sliders" size={18} />{t('tune')}</button>
  </div>
  <Slider name="bri" label={t('brightness')} value={bri} min={1} text={`${p} %`} oninput={(v, final) => device.setBrightness(v, final)} />
</section>

<style>
  .hero {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--s3);
  }
  .now {
    display: flex;
    align-items: center;
    gap: var(--s1);
  }
  .look {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: 1.75rem;
    font-weight: 300;
    letter-spacing: -0.02em;
    line-height: 1.15;
    overflow-wrap: anywhere;
  }
  .off {
    color: var(--muted);
  }
</style>
