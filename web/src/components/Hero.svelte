<script lang="ts">
  import Icon from './Icon.svelte';
  import Slider from './Slider.svelte';
  import Lights from './Lights.svelte';
  import type { Device } from '../lib/device.svelte';
  import { percent } from '../lib/color';
  import { t } from '../lib/i18n';

  let { device, lookName, stops }: { device: Device; lookName: string; stops: string[] } = $props();

  const on = $derived(!!device.state?.on);
  const bri = $derived(device.state?.bri ?? 128);
  const p = $derived(percent(bri));
</script>

<section class="hero" class:off={!on} aria-label={device.name}>
  <div class="row">
    <div class="text">
      <p class="state">{on ? t('stateOn') : t('stateOff')}</p>
      <p class="sub">{on ? `${lookName} · ${p} %` : lookName}</p>
    </div>
    <button class="power" aria-pressed={on} aria-label={on ? t('turnOff') : t('turnOn')} onclick={() => device.togglePower()}>
      <Icon name="power" size={24} />
    </button>
  </div>
  <!-- The only colour on the screen: what the decoration is doing now. -->
  <Lights {on} {bri} {stops} fx={device.seg ? device.effects[device.seg.fx] : undefined} speed={device.seg?.sx ?? 128} count={device.info?.leds.count ?? 10} />
  <Slider
    icon="sun"
    name="bri"
    label={t('brightness')}
    value={bri}
    min={1}
    text={`${p} %`}
    oninput={(v, final) => device.setBrightness(v, final)}
  />
</section>

<style>
  .hero {
    display: grid;
    gap: var(--s4);
    padding-top: var(--s2);
  }
  .row {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: var(--s4);
  }
  .text {
    min-width: 0;
  }
  .state {
    margin: 0;
    font-size: 2.3rem;
    font-weight: 300;
    letter-spacing: -0.02em;
    line-height: 1.05;
  }
  .sub {
    margin: var(--s2) 0 0;
    color: var(--muted);
    font-size: 0.95rem;
    overflow-wrap: anywhere;
  }
  .power {
    flex: none;
    width: 64px;
    height: 64px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    border: 1.5px solid var(--ink);
    color: var(--ink);
    transition:
      background 0.2s,
      color 0.2s;
  }
  .power[aria-pressed='true'] {
    background: var(--ink);
    color: var(--ink-on);
  }
</style>
