<script lang="ts">
  // The phone app: finds the decorations on the home Wi-Fi (no account needed), remembers them, and opens each one
  // directly at home. Away from home it goes through the relay with the signed-in Perkuno Lights account, which
  // sees every decoration linked to it (linking happens at home only). The control page itself is App.svelte.
  import { onMount } from 'svelte';
  import App from './App.svelte';
  import Icon from './components/Icon.svelte';
  import AccountScreen from './components/Account.svelte';
  import { AppStore, byRoom, probe, relayOrigin, route, scan, type Found, type Saved } from './lib/appstore';
  import { WledClient } from './lib/wled/client';
  import { Account, systemSignIn, type Linked } from './lib/account';
  import type { AppLink, Share } from './lib/applink';
  import { localLogin } from './lib/lockauth';
  import { RemoteClient, RemoteSession } from './lib/remote';
  import { t } from './lib/i18n';

  const origin = relayOrigin();
  const store = new AppStore(localStorage);
  const account = new Account(origin, localStorage);
  const sheet = systemSignIn();
  let signedIn = $state(!!account.session);
  /** The account's list has been read at least once since the app started (or there is no account). */
  let known = $state(!account.session);
  let email = $state(account.email);
  let linked = $state<Linked[]>([]);
  let saved = $state<Saved[]>(store.list());
  let found = $state<Found[]>([]);
  let searching = $state(false);
  let denied = $state(false);
  let view = $state<{ id: string; link: AppLink; n: number } | null>(null);
  let screen = $state<'list' | 'account'>('list');
  let opening = $state<string | null>(null);
  let unreachable = $state<string | null>(null);
  let n = 0;
  let editing = $state(false);
  let powering = $state(false);
  let powerMsg = $state<string | null>(null);
  /** A search the owner asked for has ended without a new decoration. */
  let nothingNew = $state(false);
  const groups = $derived(byRoom(saved));
  const rooms = $derived([...new Set(saved.map((d) => (d.room ?? '').trim()).filter(Boolean))]);

  account.onChange = (s) => {
    signedIn = !!s;
    email = s?.email ?? null;
    if (!s) {
      linked = [];
      known = true;
    }
  };

  const fresh = $derived(found.filter((f) => !saved.some((s) => s.id === f.id)));
  /** Decorations of the account this phone has not seen at home yet (a new phone): reachable away only. */
  const remoteOnly = $derived(linked.filter((l) => !saved.some((s) => s.rid === l.id)));
  const inAccount = (d: Saved) => !!d.rid && linked.some((l) => l.id === d.rid);
  /** Reading the account when the app starts: the home screen does not wait for it (the internet may be down). */
  let firstRead: Promise<void> = Promise.resolve();

  async function refreshAccount() {
    if (!account.session) return;
    const list = await account.devices();
    if (list) {
      linked = list;
      known = true;
      adopt();
    }
  }

  /** Can this decoration be reached through the relay? Reads the account's list again when it is not in it. */
  async function canAway(d: Saved): Promise<boolean> {
    if (!signedIn || !d.rid) return false;
    if (!known) await firstRead;
    if (!inAccount(d)) await refreshAccount();
    return signedIn && inAccount(d);
  }

  const remoteSession = (rid: string) =>
    new RemoteSession(localStorage, (i, init) => fetch(i, init), {
      origin,
      key: '',
      account: { token: account.token, ready: () => account.ready(), renew: () => account.renew(), signedIn: () => !!account.session, unlink: (id) => account.unlink(id), device: rid },
    });

  /** A decoration shared with this account and seen here at home (same MAC) is remembered with its relay id. */
  function adopt() {
    for (const f of found) {
      const l = linked.find((x) => x.mac && x.mac === f.id);
      const s = store.list().find((x) => x.id === f.id);
      if (l && (!s || s.rid !== l.id)) saved = store.put({ ...s, id: f.id, ip: f.ip, name: f.name || s?.name || l.name || 'Perkuno', rid: l.id });
    }
  }

  // "Only my account": sessions with locked decorations at home, kept while the app runs (never stored).
  const lockSessions = new Map<string, string>();
  function localFor(d: Saved): AppLink['local'] {
    const key = () => linked.find((l) => l.id === d.rid || (!!l.mac && l.mac === d.id))?.key;
    // signed out there is no key to sign in with; signed in it may still come (the list is being read, or the owner locks
    // the decoration while this page is open)
    if (!signedIn && !lockSessions.has(d.id)) return null;
    const base = `http://${d.ip}`;
    return {
      query: () => (lockSessions.has(d.id) ? 'ps=' + lockSessions.get(d.id) : ''),
      relogin: async () => {
        lockSessions.delete(d.id);
        if (!key() && !known) await firstRead;
        let k = key();
        let s = k ? await localLogin(base, k) : null;
        if (!s) {
          await refreshAccount(); // the key changed (someone lost access) – the relay has the new one
          k = key();
          s = k ? await localLogin(base, k) : null;
        }
        if (s) lockSessions.set(d.id, s);
        return !!s;
      },
    };
  }

  function shareFor(d: Saved): Share | null {
    if (!signedIn) return null;
    // the relay id can change while the page is open (unlinked and linked again), so it is looked up on every call
    const cur = () => linked.find((x) => x.id === store.list().find((s) => s.id === d.id)?.rid);
    const id = () => cur()?.id ?? '-';
    return {
      get role() {
        return cur()?.role === 'member' ? 'member' : 'owner';
      },
      members: async () => (await refreshAccount(), cur() ? account.members(id()) : null),
      invite: (e) => account.invite(id(), e),
      cancel: (e) => account.cancelInvite(id(), e),
      remove: (a) => account.removeMember(id(), a),
      lock: async (on) => {
        const r = await account.setLock(id(), on);
        if (typeof r === 'object') {
          lockSessions.delete(d.id);
          await refreshAccount();
          // sign in again with the new key – only if that page is still open (the owner may have gone back meanwhile)
          const at = nav;
          if (on && !view?.link.session)
            setTimeout(() => {
              if (at !== nav || view?.id !== d.id) return;
              viewBad = true;
              lastForce = 0;
              void open(d.id, true, true);
            }, 300);
        }
        return r;
      },
      left: () => {
        store.patch(d.id, { rid: undefined, noauto: true });
        saved = store.list();
        void refreshAccount();
        close();
      },
    };
  }

  /** On or off, as each reachable decoration said last: the switch in the list. */
  let states = $state<Record<string, boolean>>({});
  async function readState(d: Saved) {
    try {
      const st = await clientFor(d)?.getJson<{ on?: boolean }>('/json/state');
      if (typeof st?.on === 'boolean') states[d.id] = st.on;
      else delete states[d.id];
    } catch {
      delete states[d.id];
    }
  }

  let searchRun: Promise<Found[]> | null = null;
  const search = () => (searchRun ??= look().finally(() => (searchRun = null)));
  /** The remembered addresses are asked at once, the network is browsed meanwhile; every answer is shown as it comes. */
  async function look(): Promise<Found[]> {
    searching = true;
    const seen: Found[] = [];
    const asked = new Set<string>();
    const ask = async (ip: string) => {
      if (!ip || asked.has(ip)) return;
      asked.add(ip);
      const f = await probe(ip);
      if (!f || seen.some((x) => x.id === f.id)) return;
      seen.push(f);
      found = [...found.filter((x) => x.id !== f.id), f];
      adopt();
      const s = saved.find((x) => x.id === f.id);
      if (s && !view) void readState(s);
    };
    const remembered = Promise.all(saved.map((s) => ask(s.ip)));
    const r = await scan();
    denied = r.denied;
    await Promise.all([remembered, ...r.ips.map(ask)]);
    found = seen; // whatever did not answer this time is not here any more
    searching = false;
    // those not at home answer through the relay
    if (!view) for (const d of everything()) if (!seen.some((f) => f.id === d.id)) void readState(d);
    return found;
  }

  /** The screen last shown for the open decoration (App.svelte), kept when only the way to it changes. */
  let lastTab = { id: '', tab: 'home' };
  function show(d: Saved, away: boolean) {
    const rid = d.rid;
    if (lastTab.id !== d.id) lastTab = { id: d.id, tab: 'home' };
    const now = () => saved.find((x) => x.id === d.id) ?? d;
    const link: AppLink = {
      name: d.name,
      email,
      session: away && rid ? remoteSession(rid) : null,
      base: away ? '' : `http://${d.ip}`,
      list: () => close(),
      signedIn,
      signIn: () => {
        backTo = d.id;
        view = null;
        screen = 'account';
      },
      get linked() {
        return inAccount(now());
      },
      get known() {
        return known;
      },
      get tab() {
        return lastTab.tab;
      },
      set tab(v) {
        lastTab.tab = v;
      },
      auto: () => !store.list().find((x) => x.id === d.id)?.noauto,
      pair: async (code) => {
        const r = await account.link(code);
        if (!r) return false;
        store.patch(d.id, { rid: r.id, noauto: false });
        saved = store.list();
        await refreshAccount();
        return true;
      },
      pick: (base) => void add(base.replace(/^https?:\/\//, '')),
      lost: () => {
        void refreshAccount();
        close();
      },
      offline: () => {
        viewBad = true;
        void open(d.id, true, true);
      },
      recovered: () => (viewBad = false),
      switched: (on) => on && store.patch(d.id, { noauto: false }),
      unlinked: () => {
        store.patch(d.id, { rid: undefined, noauto: true });
        saved = store.list();
        void refreshAccount();
      },
      local: away ? null : localFor(d),
      share: shareFor(d),
    };
    viewBad = false;
    view = { id: d.id, link, n: ++n };
    store.current = d.id;
  }

  /** Opens a decoration: at home if it answers there, otherwise through the relay if the account has it. */
  /** A re-route asked for while another one runs: done right after it (never dropped). */
  let pending: { id: string; quiet: boolean; force: boolean } | null = null;
  /** The last forced re-open of the open page: at most one per 4 s, so a dead link cannot spin. */
  let lastForce = 0;
  let laterTimer: ReturnType<typeof setTimeout> | undefined;
  /** Counts the owner's own navigation (back to the list). */
  let nav = 0;

  /** The open page reported that it lost its decoration and has not recovered since. */
  let viewBad = false;

  /**
   * `quiet`: a background re-check (no error shown if nothing answers). `force`: the open page is not working
   * (it went offline), so it is opened again even when the way to it did not change.
   */
  async function open(id: string, quiet = false, force = false) {
    const d = store.list().find((x) => x.id === id) ?? remoteEntry(id);
    if (!d) return;
    // a window is open over a page that works (scene editor, firmware update, sharing): do not pull it away; the
    // next re-check comes by itself
    if (quiet && !force && document.querySelector('dialog[open]')) return;
    if (opening) {
      // only ever a background re-check: taps are disabled while opening, and a late re-check must not reopen a
      // page the owner has left in the meantime
      pending = { id, quiet: true, force: force || (pending?.force ?? false) };
      return;
    }
    opening = id;
    unreachable = null;
    const startNav = nav;
    const r = await route(d, found, () => canAway(d));
    opening = null;
    // the owner went back to the list meanwhile, or this is a background re-check of a page no longer shown
    if (startNav !== nav || (quiet && view?.id !== id)) {
      const next = pending;
      pending = null;
      if (next) void open(next.id, next.quiet, next.force);
      return;
    }
    const again = force && viewBad && view?.id === id && Date.now() - lastForce > 4000;
    if (again) lastForce = Date.now();
    // too soon after the last re-open: try once more a little later instead of leaving the page dead
    else if (force && viewBad && view?.id === id && !laterTimer)
      laterTimer = setTimeout(() => {
        laterTimer = undefined;
        if (viewBad && view?.id === id && document.visibilityState === 'visible') void open(id, true, true);
      }, 10000);
    if (r.via === 'home') {
      const name = r.name || d.name;
      saved = store.put({ ...d, ip: r.ip, name });
      // locked: sign in first, so the page opens with a session (no key → the page shows that it is locked)
      if (r.locked && !lockSessions.has(d.id)) await localFor({ ...d, ip: r.ip })?.relogin();
      if (startNav !== nav) return;
      if (!quiet || again || view?.link.session || view?.id !== id) show({ ...d, ip: r.ip, name }, false);
    } else if (r.via === 'away') {
      if (again || view?.id !== id || !view.link.session) {
        show(d, true);
        // at home with a slow Wi-Fi the relay may have won: look for the direct way soon, not only every 20 s
        setTimeout(() => view?.id === id && view.link.session && document.visibilityState === 'visible' && void open(id, true), 4000);
      }
    } else if (!quiet) {
      view = null;
      unreachable = id;
    }
    const next = pending;
    pending = null;
    if (next) void open(next.id, next.quiet, next.force);
  }

  /** An account decoration this phone never saw at home: an entry without an address, keyed by its relay id. */
  function remoteEntry(id: string): Saved | null {
    const l = linked.find((x) => 'r:' + x.id === id);
    return l ? { id: 'r:' + l.id, name: l.name || 'Perkuno', ip: '', rid: l.id } : null;
  }

  /** How to reach a decoration right now without opening it: directly at home, else through the relay. */
  function clientFor(d: Saved): WledClient | null {
    const f = found.find((x) => x.id === d.id);
    if (f) {
      const loc = localFor({ ...d, ip: f.ip });
      return new WledClient(`http://${f.ip}`, { timeoutMs: 5000, ...(loc ? { query: loc.query, onUnauthorized: loc.relogin } : {}) });
    }
    const l = linked.find((x) => x.id === d.rid);
    if (!signedIn || !l?.online) return null;
    return new RemoteClient(remoteSession(l.id));
  }

  /** All (or one room's) decorations on or off with one tap. */
  async function power(list: Saved[], on: boolean) {
    if (powering) return;
    powering = true;
    powerMsg = null;
    const results = await Promise.all(
      list.map(async (d) => {
        try {
          const c = clientFor(d);
          if (!c) return false;
          await c.postJson('/json/state', { on });
          states[d.id] = on;
          return true;
        } catch {
          return false;
        }
      }),
    );
    powerMsg = t(on ? 'pwOnDone' : 'pwOffDone', { n: results.filter(Boolean).length, m: list.length });
    powering = false;
  }
  async function findNew() {
    nothingNew = false;
    await search();
    nothingNew = !fresh.length;
  }
  /** Where the decoration is reached and whether it is on, in words. */
  function status(d: Saved, id: string, place: string): string {
    if (opening === id) return t('aOpening');
    return d.id in states ? `${place} · ${(states[d.id] ? t('stateOn') : t('stateOff')).toLowerCase()}` : place;
  }
  /** One decoration, from the list. */
  async function toggle(d: Saved) {
    const on = !states[d.id];
    powerMsg = null;
    states[d.id] = on; // at once under the finger
    try {
      await clientFor(d)!.postJson('/json/state', { on });
    } catch {
      powerMsg = t('sendFailed');
      void readState(d);
    }
  }
  const everything = () => [...saved, ...remoteOnly.map((l) => remoteEntry('r:' + l.id)).filter((x): x is Saved => !!x)];

  function setRoom(d: Saved, value: string) {
    let room = value;
    if (value === '__new') room = (prompt(t('pwRoomAsk')) ?? '').trim().slice(0, 30);
    if (value === '__new' && !room) return void (saved = store.list()); // cancelled: show the old choice again
    store.patch(d.id, { room: room || undefined });
    saved = store.list();
  }

  function forget(d: Saved) {
    if (!confirm(t('pwForgetAsk', { n: d.name }))) return;
    saved = store.forget(d.id);
  }

  /** A decoration seen on this network and chosen by the owner is remembered from then on. */
  async function add(ip: string) {
    const f = found.find((x) => x.ip === ip) ?? (await probe(ip));
    if (!f) return;
    const s = store.list().find((x) => x.id === f.id);
    const l = linked.find((x) => x.mac && x.mac === f.id);
    saved = store.put({ ...s, id: f.id, ip: f.ip, name: f.name || s?.name || l?.name || 'Perkuno', ...(l ? { rid: l.id } : {}) });
    await open(f.id);
  }

  /** The decoration from which the owner went to sign in: opened again right after. */
  let backTo: string | null = null;
  async function accountDone() {
    const id = backTo;
    backTo = null;
    if (!id || !signedIn) return close();
    nav++;
    screen = 'list';
    await refreshAccount(); // with it comes the key of a locked decoration
    if (!view && screen === 'list') await open(id);
  }

  function close() {
    backTo = null;
    nav++; // an opening still in progress must not bring the page back
    view = null;
    screen = 'list';
    store.current = null;
    saved = store.list();
    void search();
    void refreshAccount();
  }

  /** Android's back button (MainActivity.java): closes what is on top. False = nothing to close, the app goes to the background. */
  function back(): boolean {
    const top = [...document.querySelectorAll('dialog')].filter((d) => d.open).at(-1);
    if (top) {
      // the same event as Esc: the scene editor puts the light back, a running firmware update refuses to close
      if (top.dispatchEvent(new Event('cancel', { cancelable: true }))) top.close();
    } else if (view) close();
    else if (screen === 'account') close();
    else return false;
    return true;
  }

  onMount(() => {
    (window as unknown as { perkunoBack?: () => boolean }).perkunoBack = back;
    const first = store.current;
    // The account is read in the background: a decoration at home must open even when the internet does not work.
    if (account.session) firstRead = account.ready().then(refreshAccount).finally(() => (known = true));
    void (async () => {
      if (first?.startsWith('r:')) await firstRead;
      if (first) await open(first);
      const list = await search();
      await firstRead;
      // A new owner with one decoration: nothing to choose from.
      if (!view && screen === 'list' && !store.list().length && !linked.length && list.length === 1) await add(list[0].ip);
    })();
    // Back at home (or the app is opened again): prefer the direct way; away from home: fall back to the relay.
    const again = () => {
      if (document.visibilityState !== 'visible') return;
      void account.ready();
      if (view) void open(view.id, true);
      else if (screen === 'list') {
        // the list may be hours old
        void refreshAccount();
        void search();
      }
    };
    // away: every 20 s look whether the phone is home again (direct is faster and works without internet)
    const timer = setInterval(() => view?.link.session && again(), 20000);
    // the phone changed network (Wi-Fi ↔ mobile data): choose the way again at once, after the network settles
    let settle: ReturnType<typeof setTimeout> | undefined;
    const changed = () => {
      clearTimeout(settle);
      settle = setTimeout(again, 1500);
    };
    const conn = (navigator as Navigator & { connection?: EventTarget }).connection;
    document.addEventListener('visibilitychange', again);
    window.addEventListener('online', changed);
    conn?.addEventListener('change', changed);
    return () => {
      clearInterval(timer);
      clearTimeout(settle);
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('online', changed);
      conn?.removeEventListener('change', changed);
    };
  });
</script>

{#if view}
  {#key view.n}
    <App app={view.link} />
  {/key}
{:else if screen === 'account'}
  <AccountScreen {account} privacy={origin + '/privatumas.html'} done={() => void accountDone()} oauth={sheet ? (p) => account.oauth(p, sheet) : null} />
{:else}
  <div class="shell" data-shell={searching ? 'searching' : 'idle'} data-signed={signedIn ? 'in' : 'out'}>
    <header>
      <h1>{t('aTitle')}</h1>
      {#if saved.length}<button class="link-btn" data-act="arrange" aria-pressed={editing} onclick={() => (editing = !editing)}>{editing ? t('done') : t('manage')}</button>{/if}
      <button class="icon-btn acct" data-act="account" aria-label={signedIn ? t('aAccount') + ': ' + email : t('aSignIn')} onclick={() => (screen = 'account')}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"
          ><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c1.2-3.6 4-5.5 7-5.5s5.8 1.9 7 5.5" /></svg
        >
        {#if signedIn}<span class="dot-on" aria-hidden="true"></span>{/if}
      </button>
    </header>

    {#if saved.length + remoteOnly.length > 1 && !editing}
      <div class="two">
        <button class="chip" data-act="all-on" disabled={powering} onclick={() => power(everything(), true)}>{t('pwAllOn')}</button>
        <button class="chip" data-act="all-off" disabled={powering} onclick={() => power(everything(), false)}>{t('pwAllOff')}</button>
      </div>
    {/if}
    {#snippet sw(d: Saved)}
      {#if d.id in states && !editing}
        <button class="pw" data-power={d.id} aria-pressed={states[d.id]} aria-label={`${states[d.id] ? t('turnOff') : t('turnOn')}: ${d.name}`} onclick={() => toggle(d)}><Icon name="power" size={20} /></button>
      {/if}
    {/snippet}
    {#if powerMsg}<p class="note" role="status" data-power-msg>{powerMsg}</p>{/if}

    {#each groups as g (g.room)}
      <section class="section" data-room={g.room || undefined}>
        {#if g.room}
          <div class="section-head">
            <h2>{g.room}</h2>
            {#if groups.length > 1 && !editing}
              <button class="link-btn" data-act="room-on" disabled={powering} onclick={() => power(g.items, true)}>{t('turnOn')}</button>
              <button class="link-btn" data-act="room-off" disabled={powering} onclick={() => power(g.items, false)}>{t('turnOff')}</button>
            {/if}
          </div>
        {/if}
        <div class="grp">
          {#each g.items as d, i (d.id)}
            {@const at = found.find((f) => f.id === d.id)}
            {@const away = signedIn && inAccount(d) && !!linked.find((l) => l.id === d.rid)?.online}
            <div class="dev" data-row={d.id}>
              <div class="rw">
                <button class="open" data-dev={d.id} disabled={!!opening} onclick={() => open(d.id)}>
                  <b>{d.name}</b>
                  <small>{at ? status(d, d.id, at.locked ? `${t('aHome')} · ${t('lockedBadge').toLowerCase()}` : t('aHome')) : away ? status(d, d.id, t('rBadge')) : opening === d.id ? t('aOpening') : searching ? t('aLooking') : t('offline')}</small>
                </button>
                {@render sw(d)}
              </div>
              {#if editing}
                <div class="edit" data-edit={d.id}>
                  <select aria-label={t('pwRoom')} value={d.room ?? ''} onchange={(e) => setRoom(d, e.currentTarget.value)}>
                    <option value="">{t('pwNoRoom')}</option>
                    {#each rooms as r (r)}<option value={r}>{r}</option>{/each}
                    <option value="__new">{t('pwNewRoom')}</option>
                  </select>
                  <button class="icon-btn up" aria-label={t('pwUp')} disabled={i === 0} onclick={() => (saved = store.move(d.id, -1))}><Icon name="chevron" size={20} /></button>
                  <button class="icon-btn" aria-label={t('pwDown')} disabled={i === g.items.length - 1} onclick={() => (saved = store.move(d.id, 1))}><Icon name="chevron" size={20} /></button>
                  <button class="icon-btn del" data-act="forget-dev" aria-label={t('pwForget')} onclick={() => forget(d)}><Icon name="trash" size={20} /></button>
                </div>
              {/if}
              {#if unreachable === d.id}<p class="note why" role="alert">{signedIn ? t('aAwayOff') : t('aNeedAccount')}</p>{/if}
            </div>
          {/each}
        </div>
      </section>
    {/each}
    {#if remoteOnly.length}
      <div class="grp">
        {#each remoteOnly as l (l.id)}
          {@const d = { id: 'r:' + l.id, name: l.name || 'Perkuno', ip: '', rid: l.id }}
          <div class="dev">
            <div class="rw">
              <button class="open" data-remote-dev={l.id} disabled={!!opening} onclick={() => open(d.id)}>
                <b>{d.name}</b><small>{status(d, d.id, l.online ? t('rBadge') : t('offline'))}</small>
              </button>
              {@render sw(d)}
            </div>
            {#if unreachable === d.id}<p class="note why" role="alert">{t('offline')}</p>{/if}
          </div>
        {/each}
      </div>
    {/if}

    {#if fresh.length}
      <section class="section">
        <h2>{t('aNew')}</h2>
        <div class="grp">
          {#each fresh as f (f.id)}
            <button class="rw" data-new={f.id} disabled={!!opening} onclick={() => add(f.ip)}>
              <span class="nm"><b>{f.name || 'Perkuno'}</b><small>{f.locked ? t('lockedBadge') : t('aHome')}</small></span>
              <span class="add">{t('add')}</span>
            </button>
          {/each}
        </div>
      </section>
    {/if}

    {#if searching}
      <p class="note busy" role="status"><span class="spinner" aria-hidden="true"></span>{t('aSearching')}</p>
    {:else}
      {#if !saved.length && !fresh.length && !remoteOnly.length}
        <div class="empty">
          <Icon name="offline" size={36} />
          <p class="title">{t('aNone')}</p>
          <p class="note">{denied ? t('aDenied') : t('aNoneHint')}</p>
        </div>
      {:else if nothingNew}
        <p class="note" role="status" data-nothing-new>{denied ? t('aDenied') : t('aNoNew')}</p>
      {/if}
      <button class="chip wide" data-act="search" onclick={findNew}>{#if saved.length + remoteOnly.length}<Icon name="plus" size={18} />{t('aAdd')}{:else}<Icon name="refresh" size={18} />{t('aAgain')}{/if}</button>
    {/if}
  </div>
{/if}

<style>
  .shell {
    max-width: 520px;
    margin: 0 auto;
    padding: max(var(--s2), var(--sa-top)) max(var(--pad), var(--sa-right)) calc(var(--s6) + var(--sa-bottom))
      max(var(--pad), var(--sa-left));
    min-height: 100dvh;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: var(--s5);
  }
  header {
    min-height: 56px;
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  h1 {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: 1.45rem;
    font-weight: 650;
    line-height: 1.2;
  }
  .acct {
    position: relative;
    margin-right: calc(-1 * var(--s3));
    color: var(--text);
  }
  .dot-on {
    position: absolute;
    right: 9px;
    bottom: 10px;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #2e9d5b;
    border: 1.5px solid var(--bg);
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .wide {
    width: 100%;
    min-height: 48px;
  }
  .section-head {
    gap: var(--s4);
  }
  .section-head h2 {
    margin-right: auto;
  }
  .dev + .dev {
    border-top: 1px solid var(--line);
  }
  .open {
    flex: 1;
    min-width: 0;
    min-height: 48px;
    text-align: left;
    overflow-wrap: anywhere;
  }
  b {
    font-weight: 650;
  }
  .add {
    flex: none;
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .why {
    padding-bottom: var(--s3);
  }
  .busy {
    display: flex;
    align-items: center;
    gap: var(--s3);
  }
  .empty {
    display: grid;
    justify-items: center;
    text-align: center;
    gap: var(--s3);
    padding: var(--s6) 0;
    color: var(--muted);
  }
  .empty .title {
    margin: 0;
    color: var(--text);
    font-weight: 600;
  }
  .edit {
    display: flex;
    align-items: center;
    padding-bottom: var(--s2);
  }
  .edit .up {
    margin-left: var(--s1);
  }
  .edit .up :global(svg) {
    transform: rotate(180deg);
  }
  .edit .icon-btn:disabled {
    opacity: 0.3;
  }
  .edit select {
    flex: 1;
    min-width: 0;
    min-height: 44px;
    border: 0;
    border-radius: 12px;
    background: var(--soft);
    color: var(--text);
    font: inherit;
    font-size: 0.94rem;
    padding: 0 10px;
  }
  .del {
    color: var(--danger);
  }
  .pw {
    flex: none;
    width: 48px;
    height: 48px;
    display: grid;
    place-items: center;
    border: 1.5px solid var(--line);
    border-radius: 50%;
    color: var(--muted);
    transition:
      background 0.2s,
      color 0.2s;
  }
  .pw[aria-pressed='true'] {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--ink-on);
  }
  .spinner {
    width: 18px;
    height: 18px;
    flex: none;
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
</style>
