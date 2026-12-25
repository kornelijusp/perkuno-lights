<script lang="ts">
  import { untrack } from 'svelte';
  import Icon from './components/Icon.svelte';
  import Hero from './components/Hero.svelte';
  import Favs from './components/Favs.svelte';
  import Colors from './components/Colors.svelte';
  import Timer from './components/Timer.svelte';
  import Library from './components/Library.svelte';
  import Tuner from './components/Tuner.svelte';
  import Together from './components/Together.svelte';
  import UpdateDialog from './components/UpdateDialog.svelte';
  import Settings from './components/Settings.svelte';
  import TogetherRow from './components/TogetherRow.svelte';
  import Share from './components/Share.svelte';
  import Schedule from './components/Schedule.svelte';
  import { RemoteClient, RemoteSession, isRemotePage, pairCodeFromHash, remoteUpload } from './lib/remote';
  import { Updater } from './lib/updater.svelte';
  import { Device } from './lib/device.svelte';
  import { WledClient, normalizeBase } from './lib/wled/client';
  import { currentLook } from './lib/catalog';
  import { lang, t } from './lib/i18n';
  import type { AppLink, PhoneLink } from './lib/applink';

  // Set only inside the phone app (Shell.svelte): how this decoration is reached and what the app needs to hear back.
  // It never changes while this page is shown: the app mounts a new page for another decoration or route.
  const props: { app?: AppLink | null } = $props();
  const app = untrack(() => props.app ?? null);

  type Tab = 'home' | 'scenes' | 'time' | 'set';
  const TABS: { id: Tab; icon: string; label: string }[] = [
    { id: 'home', icon: 'sun', label: t('home') },
    { id: 'scenes', icon: 'grid', label: t('scenes') },
    { id: 'time', icon: 'clock', label: t('time') },
    { id: 'set', icon: 'gear', label: t('settings') },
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
  let tuner: ReturnType<typeof Tuner> | undefined = $state();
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
  const phone = $derived<PhoneLink | null>(
    app
      ? {
          signedIn: app.signedIn,
          signIn: () => app.signIn(),
          linked: phoneLinked,
          state: linking,
          link: () => void linkThisPhone(),
          switched: (on) => {
            app.switched(on);
            if (on) autoTried = false;
          },
          unlinked: () => {
            justLinked = false;
            autoTried = true;
            app.unlinked();
          },
        }
      : null,
  );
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
  /** Another decoration can follow this one right now (a locked one knows only how many of the owner's own there are). */
  const others = $derived(device.syncOn || device.peers.some((p) => p.ok) || (lockOn && (device.info?.perkuno?.lock?.peers ?? 0) > 0));
  // a locked decoration does not tell its name
  const shownName = $derived(device.info?.name?.trim() || app?.name || (device.locked ? 'Perkuno Lights' : device.name));
</script>

<div class="app">
  <header class="top">
    {#if app?.list}
      <button class="icon-btn back" data-act="list" aria-label={t('aList')} onclick={() => app.list?.()}><Icon name="back" size={22} /></button>
    {/if}
    <div class="who">
      {#if !session && !app && device.peers.length}
        <button class="dev" aria-haspopup="dialog" aria-label={t('chooseDevice')} onclick={() => sheet?.open()}><span class="dev-name">{device.status === 'loading' ? t('loading') : shownName}</span><Icon name="chevron" size={18} /></button>
      {:else}
        <span class="dev-name">{session && link !== 'ready' ? 'Perkuno Lights' : device.status === 'loading' ? t('loading') : shownName}</span>
      {/if}
      <span class="st">
        {#if session}<span class="away">{t('rBadge')}</span>{:else if app && device.state}<span class="place">{t('aHome')}</span>{/if}
        {#if device.state}<span class="state">{device.state.on ? t('stateOn') : t('stateOff')}</span>{/if}
        {#if lockOn}<span data-badge="locked"><Icon name="lock" size={14} /><span class="visually-hidden">{t('lockedBadge')}</span></span>{/if}
      </span>
    </div>
    {#if device.state}
      <!-- the same place on every tab -->
      <button class="power" aria-pressed={device.state.on} aria-label={device.state.on ? t('turnOff') : t('turnOn')} disabled={device.status === 'offline'} onclick={() => device.togglePower()}>
        <Icon name="power" size={22} />
      </button>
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
        <Hero {device} {lookName} stops={look.stops} ontune={() => tuner?.tune()} />
        <Favs {device} onall={() => show('scenes')} />
        <Colors {device} />
        {#if others}<TogetherRow {device} onopen={() => sheet?.open()} />{/if}
      {:else if tab === 'scenes'}
        <Library {device} {lookName} ontune={() => tuner?.tune()} oncreate={() => tuner?.create()} />
      {:else if tab === 'time'}
        {#if device.info?.perkuno?.stored !== undefined}<Schedule {device} />{:else}<Timer {device} />{/if}
      {:else}
        <Settings
          {device}
          {updater}
          {phone}
          inApp={!!app}
          away={!!session}
          share={!!app?.share && (phoneLinked || !!session)}
          fullUi={fullUiHref}
          onshare={(view) => shareSheet?.open(view)}
          onupdate={() => updDialog?.open()}
          ontogether={others ? null : () => sheet?.open()}
          onforget={forgetPhone}
        />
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
<Tuner bind:this={tuner} {device} {lookName} />
{#if app?.share}<Share bind:this={shareSheet} share={app.share} device={shownName} />{/if}
<UpdateDialog bind:this={updDialog} {updater} current={device.info?.perkuno?.fw ?? ''} />

<style>
  .app {
    max-width: 520px;
    margin: 0 auto;
    padding: max(var(--s2), var(--sa-top)) max(var(--pad), var(--sa-right)) calc(var(--tabs-h) + var(--s5)) max(var(--pad), var(--sa-left));
    min-height: 100dvh;
  }
  .top {
    display: flex;
    align-items: center;
    gap: var(--s2);
    min-height: 56px;
    margin-bottom: var(--s3);
  }
  .back {
    margin-left: -13px;
  }
  .who {
    flex: 1;
    min-width: 0;
    line-height: 1.25;
  }
  .dev {
    display: flex;
    align-items: center;
    gap: 2px;
    max-width: 100%;
    min-height: 44px;
    margin-bottom: -10px;
    text-align: left;
  }
  .dev-name {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
    font-size: 1.18rem;
    font-weight: 650;
  }
  .st {
    display: flex;
    align-items: center;
    color: var(--muted);
    font-size: 0.86rem;
    min-height: 1.25em;
  }
  .place + .state,
  .away + .state {
    text-transform: lowercase;
  }
  .place + .state::before,
  .away + .state::before {
    content: '·';
    margin: 0 5px;
  }
  .st [data-badge] {
    display: inline-flex;
    margin-left: 6px;
  }
  .power {
    flex: none;
    width: 52px;
    height: 52px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    border: 1.5px solid var(--ink);
    transition:
      background 0.2s,
      color 0.2s;
  }
  .power[aria-pressed='true'] {
    background: var(--ink);
    color: var(--ink-on);
  }
  .power:disabled {
    opacity: 0.45;
  }
  .stack {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--s5);
    transition: opacity 0.3s;
  }
  .stack[data-tab='scenes'] {
    gap: var(--s4);
    padding-bottom: 72px; /* the bar above the tabs */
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
  .tabs {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 2;
    display: flex;
    justify-content: center;
    height: var(--tabs-h);
    padding: 4px var(--s1) var(--sa-bottom);
    background: var(--bg);
    border-top: 1px solid var(--line);
  }
  .tabs button {
    flex: 1;
    max-width: 130px;
    min-width: 0;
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
</style>
