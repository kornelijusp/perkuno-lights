<script lang="ts">
  import { untrack } from 'svelte';
  import Icon from './components/Icon.svelte';
  import Hero from './components/Hero.svelte';
  import Favs from './components/Favs.svelte';
  import Colors from './components/Colors.svelte';
  import Timer from './components/Timer.svelte';
  import Library from './components/Library.svelte';
  import Tune from './components/Tune.svelte';
  import Together from './components/Together.svelte';
  import UpdateDialog from './components/UpdateDialog.svelte';
  import Remote from './components/Remote.svelte';
  import Share from './components/Share.svelte';
  import Schedule from './components/Schedule.svelte';
  import { RemoteClient, RemoteSession, isRemotePage, pairCodeFromHash, remoteUpload } from './lib/remote';
  import { Updater } from './lib/updater.svelte';
  import { Device } from './lib/device.svelte';
  import { WledClient, normalizeBase } from './lib/wled/client';
  import { currentLook } from './lib/catalog';
  import { lang, t } from './lib/i18n';
  import type { AppLink } from './lib/applink';

  // Set only inside the phone app (Shell.svelte): how this decoration is reached and what the app needs to hear back.
  // It never changes while this page is shown: the app mounts a new page for another decoration or route.
  const props: { app?: AppLink | null } = $props();
  const app = untrack(() => props.app ?? null);

  type Tab = 'home' | 'scenes' | 'tune';
  const TABS: { id: Tab; icon: string; label: string }[] = [
    { id: 'home', icon: 'home', label: t('home') },
    { id: 'scenes', icon: 'grid', label: t('scenes') },
    { id: 'tune', icon: 'sliders', label: t('tune') },
  ];

  // Served by the relay (away from home): same page, requests go through the relay with this phone's token.
  const session = app ? app.session : isRemotePage() ? new RemoteSession() : null;
  type Link = 'none' | 'claiming' | 'ready' | 'code' | 'full' | 'failed';
  let link = $state<Link>(session?.token ? 'ready' : 'none');

  // "Only my account" at home: every request carries the session this phone signed in with (Shell.svelte).
  const local = app?.local ?? null;
  const device = session
    ? new Device(() => new RemoteClient(session))
    : new Device((base) => new WledClient(base, local ? { query: local.query, onUnauthorized: local.relogin } : {}));
  let shareSheet: ReturnType<typeof Share> | undefined = $state();
  const lockOn = $derived(!!device.info?.perkuno?.lock?.on);
  let tab = $state<Tab>(TABS.find((x) => x.id === app?.tab)?.id ?? 'home');
  let sheet: ReturnType<typeof Together> | undefined = $state();
  // a locked decoration at home: requests to it carry the session, and after the restart (sessions live in its RAM)
  // the phone signs in again; downloads from the update server go out unchanged
  const lockedFetch = local
    ? async (url: string, init?: RequestInit): Promise<Response> => {
        const own = !!device.base && url.startsWith(device.base);
        const withPs = () => (own && local.query() ? url + (url.includes('?') ? '&' : '?') + local.query() : url);
        let r = await fetch(withPs(), init);
        if (!own) return r;
        const locked = r.status === 401 || (url.endsWith('/json/info') && r.ok && (await r.clone().json().catch(() => ({})))?.locked === true);
        if (locked && (await local.relogin())) r = await fetch(withPs(), init);
        return r;
      }
    : undefined;
  const updater = session
    ? new Updater(device, { fetch: session.fetch, upload: remoteUpload(session) })
    : new Updater(device, lockedFetch ? { fetch: lockedFetch } : {});
  let updDialog: ReturnType<typeof UpdateDialog> | undefined = $state();
  let fsFullUi = $state(false); // /wled.htm copy left by tools/install-device.sh (filesystem install)

  // #d=192.168.1.20 → control another decoration from this page (WLED answers CORS *).
  const baseFromHash = () => normalizeBase(new URLSearchParams(location.hash.slice(1)).get('d') ?? '');

  $effect(() => {
    if (!session) return;
    session.onAuthLost = () => {
      session.forget();
      device.close();
      link = 'none';
      app?.lost();
    };
    if (app) return; // the app links itself at home, there is no link to open
    const claim = () => {
      const code = pairCodeFromHash(location.hash);
      if (!code) return;
      history.replaceState(null, '', location.pathname + location.search); // single use: keep it out of the address bar and history
      const had = !!session.token; // an already linked phone that opens an old link simply stays linked
      link = 'claiming';
      void session.claim(code, navigator.platform || '').then((res) => (link = res === 'ok' || had ? 'ready' : res));
    };
    claim();
    window.addEventListener('hashchange', claim); // the link opened in a tab that already shows this page
    return () => window.removeEventListener('hashchange', claim);
  });

  $effect(() => {
    if (session) {
      if (link !== 'ready') return;
      void device.open('/api/d');
      return () => device.close();
    }
    if (app) {
      void device.open(app.base);
      return () => device.close();
    }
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
    if (session || app) return; // WLED's own pages are not served through the relay, and the app has no way back from them
    // Answers can arrive out of order when the decoration is switched quickly: keep only the current one.
    fetch(base + '/wled.htm', { method: 'HEAD' })
      .then((r) => device.base === base && (fsFullUi = r.ok))
      .catch(() => device.base === base && (fsFullUi = false));
  });

  // Look for a newer firmware once the decoration is known (at most once a day, silent without internet).
  // Derived values, so the check below reruns only when the decoration changes, not on every state message.
  const mac = $derived(device.info?.mac);
  const ready = $derived(device.status === 'ready');
  $effect(() => {
    const known = !!mac && ready;
    untrack(() => {
      if (updater.busy) return; // never disturb a running update
      updater.reset();
      if (known) void updater.auto();
    });
  });

  // Perkuno firmware keeps the stock WLED UI at /?wled (reported in /json/info → perkuno.full).
  const fullUiHref = $derived(
    device.info?.perkuno?.full ? device.base + device.info.perkuno.full : fsFullUi ? device.base + '/wled.htm' : null,
  );

  // Back in front (phone unlocked, app reopened): connect again at once instead of waiting for the next try.
  $effect(() => {
    const front = () => document.visibilityState === 'visible' && device.wake();
    document.addEventListener('visibilitychange', front);
    return () => document.removeEventListener('visibilitychange', front);
  });

  // The app: at home with the remote switch on, this phone links itself (no link, no QR code).
  let justLinked = $state(false);
  const phoneLinked = $derived(justLinked || (app?.linked ?? false));
  let linking = $state<'idle' | 'busy' | 'failed'>('idle');
  let autoTried = false;
  async function linkThisPhone() {
    if (!app || linking === 'busy') return;
    linking = 'busy';
    const code = await device.requestPair();
    justLinked = code ? await app.pair(code) : false;
    linking = phoneLinked ? 'idle' : 'failed';
    void device.refreshInfo();
  }
  const remoteUp = $derived(!!device.info?.perkuno?.remote?.on && !!device.info?.perkuno?.remote?.conn);
  $effect(() => {
    if (!app || session || !remoteUp || !app.known) return;
    untrack(() => {
      if (!app.signedIn || phoneLinked || autoTried || !app.auto()) return;
      autoTried = true;
      void linkThisPhone();
    });
  });
  // At home the decoration stopped answering (the phone left the Wi-Fi): the app decides whether to go through the relay.
  $effect(() => {
    // the page lost its decoration (Wi-Fi ↔ mobile data, relay link dropped): the app chooses the way again
    // (not during a firmware update: the decoration restarts then, and the progress window must stay)
    if (app && device.status === 'offline' && !device.locked && !updater.step) untrack(() => app.offline());
    else if (app && device.status === 'ready') untrack(() => app.recovered?.());
  });

  function pick(base: string) {
    if (app) return app.pick(base);
    location.hash = base ? `d=${base.replace(/^https?:\/\//, '')}` : '';
  }

  async function forgetPhone() {
    if (!session || !confirm(t(app ? 'rForgetAccAsk' : 'rForgetAsk'))) return;
    if (!(await session.unlinkThisPhone())) return void (device.sendError = true);
    device.close();
    link = 'none';
    app?.unlinked(); // and do not link it again by itself at home
    app?.lost();
  }

  function show(next: Tab) {
    tab = next;
    if (app) app.tab = next;
    window.scrollTo(0, 0);
  }

  const look = $derived(
    device.state
      ? currentLook(device.state, device.effects, device.palettes, device.presets, device.fxdata, lang)
      : { name: '', stops: ['#ffb45a', '#ff7a59'], known: false },
  );
  const lookName = $derived(look.known ? look.name : t('custom'));
  // a locked decoration does not tell its name
  const shownName = $derived(device.info?.name?.trim() || app?.name || (device.locked ? 'Perkuno Lights' : device.name));
</script>

<div class="app">
  <header class="top">
    {#if app?.list}
      <button class="icon-btn" data-act="list" aria-label={t('aList')} onclick={() => app.list?.()}><Icon name="back" size={22} /></button>
    {/if}
    {#if session}
      <span class="device-btn"><span class="dev-name">{link !== 'ready' ? 'Perkuno Lights' : device.status === 'loading' ? t('loading') : shownName}</span></span>
      <span class="away"><Icon name="link" size={14} />{t('rBadge')}</span>
    {:else}
      <button class="device-btn" aria-haspopup="dialog" aria-label={t('chooseDevice')} onclick={() => sheet?.open()}>
        <span class="dev-name">{device.status === 'loading' ? t('loading') : shownName}</span>
        <Icon name="chevron" size={18} />
      </button>
    {/if}
    {#if lockOn}<span class="away" data-badge="locked"><Icon name="lock" size={14} />{t('lockedBadge')}</span>{/if}
    {#if device.state}
      <!-- sync with the other decorations here, always one tap away -->
      <button class="together" data-act="sync" aria-haspopup="dialog" aria-pressed={device.syncOn} onclick={() => sheet?.open()}>
        <Icon name="link" size={16} />{device.syncOn && device.together > 1 ? t('nTogether', { n: device.together }) : t('syncShort')}
      </button>
    {/if}
    {#if app?.share && device.state && (phoneLinked || session)}
      <button class="icon-btn" data-act="share" aria-haspopup="dialog" aria-label={t('share')} onclick={() => shareSheet?.open()}><Icon name="people" size={22} /></button>
    {/if}
  </header>

  {#if session && link !== 'ready'}
    {#if link === 'claiming'}
      <div class="center" role="status" aria-live="polite" data-link="claiming">
        <span class="spinner" aria-hidden="true"></span>
        <p>{t('rClaiming')}</p>
      </div>
    {:else}
      <div class="center" role={link === 'none' ? undefined : 'alert'} data-link={link}>
        <Icon name="link" size={36} />
        <p class="title">{link === 'code' ? t('rBadCode') : t('rNoneTitle')}</p>
        <p class="hint">{link === 'code' ? t('rBadCodeHint') : link === 'full' ? t('rFull') : link === 'failed' ? t('rClaimFailed') : t('rNoneHint')}</p>
      </div>
    {/if}
  {:else if device.status === 'loading' && !device.state}
    <div class="center" role="status" aria-live="polite">
      <span class="spinner" aria-hidden="true"></span>
      <p>{t('loading')}</p>
    </div>
  {:else if device.status === 'offline' && !device.state && device.locked}
    <div class="center" role="alert" data-locked>
      <Icon name="lock" size={36} />
      <p class="title">{t('lockedBadge')}</p>
      <p class="hint">{!app ? t('lockedPage') : app.signedIn ? t('aLockedOther', { e: app.email ?? '' }) : t('aLocked')}</p>
      {#if app && !app.signedIn}
        <button class="chip primary" data-act="locked-sign-in" onclick={() => app.signIn()}>{t('aSignIn')}</button>
      {/if}
      {#if app}<button class="chip" class:primary={app.signedIn} data-act="locked-retry" onclick={() => app.offline()}><Icon name="refresh" size={18} />{t('retry')}</button>{/if}
    </div>
  {:else if device.status === 'offline' && !device.state}
    <div class="center" role="alert">
      <Icon name="offline" size={36} />
      <p class="title">{t('offline')}</p>
      <p class="hint">{session ? t('rOfflineHint') : t('offlineHint')}</p>
      <button class="chip primary" data-act="retry" onclick={() => (app ? app.offline() : device.retry())}><Icon name="refresh" size={18} />{t('retry')}</button>
    </div>
  {:else if device.state}
    {#if device.status === 'offline' || device.conn === 'closed'}
      <p class="banner" role="status">{t('reconnecting')}</p>
    {/if}
    {#if device.sendError}
      <p class="banner err" role="alert">{t('sendFailed')}</p>
    {/if}
    <main class="stack" class:dim={device.status === 'offline'} data-tab={tab}>
      {#if tab === 'home'}
        {#if updater.manifest}
          <button class="upd-banner" data-act="update" onclick={() => updDialog?.open()}>
            <Icon name="refresh" size={18} /><span>{t('updAvailable', { v: updater.manifest.fw })}</span><span class="go">{t('updShow')}</span>
          </button>
        {/if}
        <Hero {device} {lookName} stops={look.stops} />
        <Favs {device} onall={() => show('scenes')} />
        <Colors {device} />
        <Timer {device} />
      {:else if tab === 'scenes'}
        <Library {device} />
      {:else}
        <Tune {device} {lookName} />
        {#if device.info?.perkuno?.stored !== undefined}<Schedule {device} />{/if}
        {#if updater.supported}
          <div class="upd-row">
            <span class="nm">{#if device.info?.perkuno?.model}<b class="model" data-model={device.info.perkuno.model.code}>{device.info.perkuno.model.name} · {device.info.perkuno.model.code}</b>{/if}{t('upd')} {device.info?.perkuno?.fw}
              <small data-upd="status" role="status">
                {#if updater.check === 'checking'}{t('updChecking')}
                {:else if updater.check === 'latest'}{t('updLatest')}
                {:else if updater.check === 'failed'}{t('updFailed')}
                {:else if updater.manifest}{t('updAvailable', { v: updater.manifest.fw })}{/if}
              </small>
            </span>
            {#if updater.manifest}
              <button class="chip primary" data-act="update" onclick={() => updDialog?.open()}>{t('updShow')}</button>
            {:else}
              <button class="chip" data-act="check" disabled={updater.check === 'checking'} onclick={() => updater.run()}>{t('updCheck')}</button>
            {/if}
          </div>
        {/if}
        {#if !session}
          <Remote
            {device}
            phone={app ? { signedIn: app.signedIn, signIn: () => app.signIn(), linked: phoneLinked, state: linking, link: linkThisPhone, switched: (on) => (app.switched(on), on && (autoTried = false)), unlinked: () => ((justLinked = false), (autoTried = true), app.unlinked()) } : null}
          />
        {/if}
        <footer>
          {#if session}
            <button class="linkish" data-act="forget" onclick={forgetPhone}>{t(app ? 'rForgetAcc' : 'rForget')}</button>
          {:else if !app}
            <a href={device.base + '/settings'}>{t('advanced')}</a>
            {#if fullUiHref}<a href={fullUiHref}>{t('fullWled')}</a>{/if}
          {/if}
          <span class="ver">WLED {device.info?.ver ?? ''} · UI {__APP_VERSION__}</span>
        </footer>
      {/if}
    </main>

    <nav class="tabs" aria-label="Perkuno Lights">
      {#each TABS as x (x.id)}
        <button data-tab={x.id} aria-current={tab === x.id ? 'page' : undefined} onclick={() => show(x.id)}>
          <Icon name={x.icon} size={22} /><span>{x.label}</span>
        </button>
      {/each}
    </nav>
  {/if}
</div>

<Together bind:this={sheet} {device} onpick={pick} />
{#if app?.share}<Share bind:this={shareSheet} share={app.share} />{/if}
<UpdateDialog bind:this={updDialog} {updater} current={device.info?.perkuno?.fw ?? ''} />

<style>
  .app {
    max-width: 520px;
    margin: 0 auto;
    padding: max(var(--s3), var(--sa-top)) max(var(--s5), var(--sa-right)) calc(96px + var(--sa-bottom)) max(var(--s5), var(--sa-left));
    min-height: 100dvh;
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s3);
    min-height: 52px;
    margin-bottom: var(--s4);
  }
  .device-btn {
    display: inline-flex;
    align-items: center;
    gap: var(--s1);
    min-height: 44px;
    font-size: 1rem;
    font-weight: 600;
    letter-spacing: 0.01em;
    min-width: 0;
    margin-right: auto; /* stays next to the back button in the app */
  }
  .dev-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .together {
    flex: none;
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.86rem;
    color: var(--muted);
  }
  .together[aria-pressed='true'] {
    color: var(--text);
  }
  .stack {
    display: grid;
    gap: var(--s6);
    transition: opacity 0.3s;
  }
  .stack[data-tab='scenes'] {
    gap: var(--s4);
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
    color: var(--muted);
  }
  .center p {
    margin: 0;
  }
  .title {
    color: var(--text);
    font-size: 1.6rem;
    font-weight: 300;
  }
  .hint {
    max-width: 32ch;
  }
  .spinner {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    border: 1.5px solid var(--line);
    border-top-color: var(--ink);
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .banner {
    margin: 0 0 var(--s4);
    padding: var(--s3) var(--s4);
    border-radius: var(--r-s);
    border: 1px solid var(--line);
    color: var(--muted);
    font-size: 0.9rem;
  }
  .err {
    color: var(--danger);
    border-color: var(--danger);
  }
  .upd-banner {
    display: flex;
    align-items: center;
    gap: var(--s3);
    min-height: 52px;
    padding: 0 var(--s4);
    border: 1px solid var(--ink);
    border-radius: var(--r-m);
    text-align: left;
    font-size: 0.92rem;
  }
  .upd-banner .go {
    margin-left: auto;
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .upd-row {
    display: flex;
    align-items: center;
    gap: var(--s3);
    padding-top: var(--s4);
    border-top: 1px solid var(--line);
  }
  .upd-row .nm {
    flex: 1;
    min-width: 0;
    font-size: 0.92rem;
  }
  .upd-row small {
    display: block;
    color: var(--muted);
    font-size: 0.82rem;
    min-height: 1.2em;
  }
  footer {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--s4);
    align-items: center;
    font-size: 0.86rem;
  }
  .away {
    display: inline-flex;
    align-items: center;
    gap: var(--s1);
    color: var(--muted);
    font-size: 0.82rem;
  }
  .linkish {
    color: var(--muted);
    min-height: 44px;
    font-size: 0.86rem;
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  footer a {
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    text-underline-offset: 3px;
  }
  .ver {
    margin-left: auto;
    color: var(--muted);
    font-size: 0.76rem;
  }
  .tabs {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    justify-content: center;
    gap: var(--s2);
    padding: var(--s2) var(--s4) max(var(--s2), var(--sa-bottom));
    background: var(--bg);
    border-top: 1px solid var(--line);
  }
  .tabs button {
    flex: 1;
    max-width: 150px;
    min-height: 56px;
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 2px;
    font-size: 0.74rem;
    color: var(--muted);
  }
  .tabs [aria-current='page'] {
    color: var(--text);
    font-weight: 650;
  }
  .model {
    display: block;
    font-weight: 650;
  }
</style>
