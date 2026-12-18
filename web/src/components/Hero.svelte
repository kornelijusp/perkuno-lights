<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Device } from '../lib/device.svelte';
  import { percent } from '../lib/color';
  import { t } from '../lib/i18n';

  let { device, lookName, stops }: { device: Device; lookName: string; stops: string[] } = $props();

  const on = $derived(!!device.state?.on);
  const bri = $derived(device.state?.bri ?? 128);
  const p = $derived(percent(bri));
  const glow = $derived(stops[0]);
  const glow2 = $derived(stops[stops.length - 1]);
  const grad = $derived(`linear-gradient(135deg, ${stops.join(', ')})`);
  const bar = $derived(`linear-gradient(to right, ${stops.join(', ')})`);
</script>

<section class="hero" class:off={!on} style="--glow:{glow}; --glow2:{glow2}; --grad:{grad}" aria-label={device.name}>
  <div class="halo" aria-hidden="true"></div>
  <div class="row">
    <div class="text">
      <p class="state">{on ? t('stateOn') : t('stateOff')}</p>
      <p class="sub">{on ? `${lookName} · ${p} %` : lookName}</p>
    </div>
    <button
      class="power"
      aria-pressed={on}
      aria-label={on ? t('turnOff') : t('turnOn')}
      onclick={() => device.togglePower()}
    >
      <Icon name="power" size={34} />
    </button>
  </div>
  <label class="bri">
    <span class="visually-hidden">{t('brightness')}</span>
    <span class="bri-icon" aria-hidden="true"><Icon name="sun" size={20} /></span>
    <input
      class="pill-range"
      type="range"
      min="1"
      max="255"
      value={bri}
      style="--p:{((bri - 1) / 254) * 100}%; --fill:{on ? bar : 'var(--muted)'}"
      aria-valuetext={`${p} %`}
      oninput={(e) => device.setBrightness(+e.currentTarget.value)}
      onchange={(e) => device.setBrightness(+e.currentTarget.value, true)}
    />
    <span class="bri-val" aria-hidden="true">{p} %</span>
  </label>
</section>

<style>
  .hero {
    position: relative;
    overflow: hidden;
    border-radius: var(--r-l);
    border: 1px solid var(--border);
    background: var(--surface);
    padding: var(--s5) var(--s4) var(--s4);
    display: grid;
    gap: var(--s4);
    isolation: isolate;
  }
  .halo {
    position: absolute;
    inset: -40% -20% auto auto;
    width: 85%;
    aspect-ratio: 1;
    border-radius: 50%;
    background:
      radial-gradient(circle at 35% 40%, color-mix(in srgb, var(--glow) 55%, transparent) 0%, transparent 60%),
      radial-gradient(circle at 70% 75%, color-mix(in srgb, var(--glow2) 45%, transparent) 0%, transparent 60%);
    z-index: -1;
    transition: opacity 0.4s ease;
  }
  .off .halo {
    opacity: 0;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s4);
  }
  .text {
    min-width: 0;
  }
  .state {
    margin: 0;
    font-size: 1.9rem;
    font-weight: 750;
    letter-spacing: -0.02em;
    line-height: 1.1;
  }
  .sub {
    margin: var(--s1) 0 0;
    color: var(--muted);
    font-size: 0.98rem;
    overflow-wrap: anywhere;
  }
  .power {
    flex: none;
    width: 76px;
    height: 76px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--surface-2);
    border: 1px solid var(--border);
    color: var(--muted);
    transition:
      background 0.2s ease,
      box-shadow 0.3s ease,
      color 0.2s ease;
  }
  .power[aria-pressed='true'] {
    background: var(--grad);
    color: #14110c;
    border-color: transparent;
    box-shadow: 0 0 0 6px color-mix(in srgb, var(--glow) 22%, transparent), 0 8px 32px color-mix(in srgb, var(--glow) 45%, transparent);
  }
  .bri {
    position: relative;
    display: block;
  }
  .bri-icon,
  .bri-val {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    pointer-events: none;
    color: #fff;
    mix-blend-mode: difference;
    font-weight: 650;
    font-size: 0.92rem;
  }
  .bri-icon {
    left: 14px;
    display: flex;
  }
  .bri-val {
    right: 14px;
  }
</style>
