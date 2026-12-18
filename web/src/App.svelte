<script lang="ts">
  import Icon from './components/Icon.svelte';
  import Hero from './components/Hero.svelte';
  import Scenes from './components/Scenes.svelte';
  import Colors from './components/Colors.svelte';
  import Effects from './components/Effects.svelte';
  import Timer from './components/Timer.svelte';
  import DeviceSheet from './components/DeviceSheet.svelte';
  import { Device } from './lib/device.svelte';
  import { normalizeBase } from './lib/wled/client';
  import { currentLook } from './lib/catalog';
  import { lang, t } from './lib/i18n';

  const device = new Device();
  let sheet: ReturnType<typeof DeviceSheet> | undefined = $state();
  let fsFullUi = $state(false); // /wled.htm copy left by tools/install-device.sh (filesystem install)

  // #d=192.168.1.20 → control another decoration from this page (WLED answers CORS *).
  const baseFromHash = () => normalizeBase(new URLSearchParams(location.hash.slice(1)).get('d') ?? '');

  $effect(() => {
    const go = () => void device.open(baseFromHash());
    go();
    window.addEventListener('hashchange', go);
    return () => {
      window.removeEventListener('hashchange', go);
      device.close();
    };
  });

  $effect(() => {
    document.title = device.status === 'ready' ? device.name : t('loading');
  });

  $effect(() => {
    const base = device.base;
    fsFullUi = false;
    fetch(base + '/wled.htm', { method: 'HEAD' })
      .then((r) => (fsFullUi = r.ok))
      .catch(() => (fsFullUi = false));
  });

  // Perkuno firmware keeps the stock WLED UI at /?wled (reported in /json/info → perkuno.full).
  const fullUiHref = $derived(
    device.info?.perkuno?.full
      ? device.base + device.info.perkuno.full
      : fsFullUi
        ? device.base + '/wled.htm'
        : null,
  );

  function pick(base: string) {
    location.hash = base ? `d=${base.replace(/^https?:\/\//, '')}` : '';
  }

  const look = $derived(
    device.state
      ? currentLook(device.state, device.effects, device.palettes, device.presets, device.fxdata, lang)
      : { name: '', stops: ['#ffb45a', '#ff7a59'], known: false },
  );
  const lookName = $derived(look.known ? look.name : t('custom'));
  const glow = $derived(look.stops[0]);
</script>

<div class="app" style="--glow:{glow}">
  <header class="top">
    <button class="device-btn" aria-haspopup="dialog" aria-label={t('chooseDevice')} onclick={() => sheet?.open()}>
      <span class="dev-name">{device.status === 'loading' ? t('loading') : device.name}</span>
      <Icon name="chevron" size={20} />
    </button>
  </header>

  {#if device.status === 'loading' && !device.state}
    <div class="center" role="status" aria-live="polite">
      <span class="spinner" aria-hidden="true"></span>
      <p>{t('loading')}</p>
    </div>
  {:else if device.status === 'offline' && !device.state}
    <div class="center" role="alert">
      <span class="big-icon"><Icon name="offline" size={40} /></span>
      <p class="title">{t('offline')}</p>
      <p class="hint">{t('offlineHint')}</p>
      <button class="chip primary" onclick={() => device.retry()}><Icon name="refresh" size={18} />{t('retry')}</button>
    </div>
  {:else if device.state}
    {#if device.status === 'offline' || device.conn === 'closed'}
      <p class="banner" role="status">{t('reconnecting')}</p>
    {/if}
    {#if device.sendError}
      <p class="banner err" role="alert">{t('sendFailed')}</p>
    {/if}
    <main class="stack" class:dim={device.status === 'offline'}>
      <Hero {device} {lookName} stops={look.stops} />
      <Scenes {device} />
      <Colors {device} />
      <Effects {device} />
      <Timer {device} />
      <footer>
        <a href={device.base + '/settings'}><Icon name="sliders" size={18} />{t('advanced')}</a>
        {#if fullUiHref}<a href={fullUiHref}><Icon name="list" size={18} />{t('fullWled')}</a>{/if}
        <span class="ver">WLED {device.info?.ver ?? ''} · UI {__APP_VERSION__}</span>
      </footer>
    </main>
  {/if}
</div>

<DeviceSheet bind:this={sheet} {device} onpick={pick} />

<style>
  .app {
    max-width: 560px;
    margin: 0 auto;
    padding: max(var(--s3), env(safe-area-inset-top)) var(--s3) max(var(--s6), env(safe-area-inset-bottom));
    min-height: 100dvh;
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 52px;
    margin-bottom: var(--s2);
  }
  .device-btn {
    display: inline-flex;
    align-items: center;
    gap: var(--s1);
    min-height: 44px;
    padding: 0 var(--s2);
    margin-left: calc(-1 * var(--s2));
    border-radius: var(--r-m);
    font-size: 1.2rem;
    font-weight: 700;
    max-width: 100%;
  }
  .dev-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .stack {
    display: grid;
    gap: var(--s3);
    transition: opacity 0.3s;
  }
  .dim {
    opacity: 0.55;
    pointer-events: none;
  }
  .center {
    min-height: 60dvh;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: var(--s3);
    text-align: center;
    padding: var(--s5);
    color: var(--muted);
  }
  .center p {
    margin: 0;
  }
  .title {
    color: var(--text);
    font-size: 1.3rem;
    font-weight: 700;
  }
  .hint {
    max-width: 32ch;
  }
  .big-icon {
    color: var(--muted);
  }
  .spinner {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    border: 3px solid var(--border);
    border-top-color: var(--accent);
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .primary {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-ink);
  }
  .banner {
    margin: 0 0 var(--s3);
    padding: var(--s2) var(--s3);
    border-radius: var(--r-m);
    background: var(--surface-2);
    color: var(--muted);
    font-size: 0.9rem;
  }
  .err {
    color: var(--danger);
  }
  footer {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2) var(--s4);
    align-items: center;
    padding: var(--s3) var(--s1);
    font-size: 0.9rem;
  }
  footer a {
    color: var(--muted);
    text-decoration: none;
    display: inline-flex;
    align-items: center;
    gap: var(--s2);
    min-height: 44px;
  }
  .ver {
    margin-left: auto;
    color: var(--muted);
    font-size: 0.78rem;
    opacity: 0.8;
  }
</style>
