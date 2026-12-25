<script lang="ts">
  // Sharing a decoration with family members and the owner's "Only my account" lock (phone app only).
  // Two screens opened from the settings: the people, and the lock. Who may do what is decided by the relay
  // (relay/server.mjs); this only shows it and asks.
  import Icon from './Icon.svelte';
  import type { Share } from '../lib/applink';
  import type { Members } from '../lib/account';
  import { t } from '../lib/i18n';

  let { share, device }: { share: Share; device: string } = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  let data = $state<Members | null>(null);
  let loading = $state(false);
  let email = $state('');
  let busy = $state(false);
  let msg = $state<string | null>(null);

  let view = $state<'people' | 'lock'>('people');

  export async function open(what: 'people' | 'lock') {
    view = what;
    msg = null;
    dialog?.showModal();
    await load();
  }

  async function load() {
    loading = true;
    data = await share.members();
    owner = share.role === 'owner';
    loading = false;
  }

  async function invite(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    busy = true;
    const r = await share.invite(email.trim());
    busy = false;
    msg = r === 'ok' ? null : r === 'email' ? t('shBadEmail') : r === 'already' ? t('shAlready') : r === 'full' ? t('shFull') : t('shFailed');
    if (r === 'ok') {
      email = '';
      await load();
    }
  }

  async function remove(id: string, mail: string, me: boolean) {
    if (!confirm(me ? t('shLeaveAsk') : t('shRemoveAsk', { e: mail || '?' }))) return;
    busy = true;
    const ok = await share.remove(id);
    busy = false;
    if (!ok) return void (msg = t('shFailed'));
    if (me) {
      dialog?.close();
      share.left();
      return;
    }
    await load();
  }

  async function cancel(mail: string) {
    busy = true;
    await share.cancel(mail);
    busy = false;
    await load();
  }

  async function toggleLock() {
    if (!data) return;
    const on = !data.locked;
    if (!on && !confirm(t('lockOffNote'))) return;
    busy = true;
    const r = await share.lock(on);
    busy = false;
    if (typeof r === 'object') data = { ...data, locked: r.locked };
    else msg = r === 'owner' ? t('lockOwnerOnly') : r === 'offline' ? t('lockOffline') : t('shFailed');
  }

  let owner = $state(true);
  const role = (r: string) => (r === 'owner' ? t('shOwner') : t('shMember'));
</script>

<dialog bind:this={dialog} class="page" aria-labelledby="sh-h" data-sheet="share" data-view={view}>
  <header>
    <button class="icon-btn back" data-act="share-close" aria-label={t('aBack')} onclick={() => dialog?.close()}><Icon name="back" size={22} /></button>
    <!-- svelte-ignore a11y_autofocus -->
    <h3 id="sh-h" tabindex="-1" autofocus>{view === 'people' ? t('people') : t('lockTitle')}<small>{device}</small></h3>
  </header>

  {#if loading && !data}
    <p class="note" role="status">{t('loading')}</p>
  {:else if !data}
    <p class="note" role="alert">{t('shFailed')}</p>
  {:else if view === 'people'}
    <div class="grp" data-members={data.members.length}>
      {#each data.members as m (m.id)}
        <div class="rw" data-member={m.email}>
          <span class="nm">{m.email || '—'}<small>{m.me ? `${t('shYou')} · ${role(m.role).toLowerCase()}` : role(m.role)}</small></span>
          {#if !m.me && m.role !== 'owner'}<button class="link-btn danger" data-act="remove" disabled={busy} onclick={() => remove(m.id, m.email, false)}>{t('shRemove')}</button>{/if}
        </div>
      {/each}
      {#each data.invites as mail (mail)}
        <div class="rw" data-invite={mail}>
          <span class="nm">{mail}<small>{t('shInvited')}</small></span>
          <button class="link-btn" data-act="cancel" disabled={busy} onclick={() => cancel(mail)}>{t('shCancel')}</button>
        </div>
      {/each}
    </div>

    <form class="section" novalidate onsubmit={invite}>
      <h2><label for="sh-email">{t('shInviteLabel')}</label></h2>
      <div class="line">
        <input id="sh-email" type="email" autocomplete="off" autocapitalize="off" spellcheck="false" bind:value={email} placeholder="vardas@pastas.lt" />
        <button class="chip primary" data-act="invite" disabled={busy || !email.trim()}>{t('shInviteBtn')}</button>
      </div>
      {#if msg}<p class="err" role="alert">{msg}</p>{/if}
      <p class="note">{t('shInviteHint')}</p>
    </form>

    {#each data.members.filter((m) => m.me) as m (m.id)}
      <div class="grp">
        <button class="rw" data-act="leave" disabled={busy} onclick={() => remove(m.id, m.email, true)}><span class="nm danger">{t('shLeave')}<small>{t('shLeaveHint')}</small></span></button>
      </div>
    {/each}
  {:else}
    <div class="grp">
      <div class="rw">
        <span class="nm">{t('lockSwitch')}<small>{data.locked ? t('lockIsOn') : t('lockIsOff')}</small></span>
        <button class="switch" role="switch" data-sw="lock" aria-checked={data.locked} aria-label={t('lockTitle')} disabled={busy || !owner} onclick={toggleLock}></button>
      </div>
    </div>
    {#if msg}<p class="err" role="alert">{msg}</p>{/if}
    <p class="note">{owner ? t('lockHint') : t('lockOwnerOnly')}</p>
    {#if owner}<p class="note">{t('lockReset')}</p>{/if}
  {/if}
</dialog>

<style>
  header {
    display: flex;
    align-items: center;
    gap: var(--s2);
    min-height: 56px;
  }
  .back {
    margin-left: -13px;
  }
  h3 {
    flex: 1;
    min-width: 0;
    font-size: 1.18rem;
    font-weight: 650;
    line-height: 1.2;
  }
  small {
    display: block;
    color: var(--muted);
    font-size: 0.84rem;
    font-weight: 400;
  }
  .line {
    display: flex;
    gap: var(--s2);
  }
  .line input {
    flex: 1;
    min-width: 0;
    min-height: 48px;
    padding: 0 var(--s3);
    border: 1px solid var(--line);
    border-radius: var(--r-s);
    background: var(--surface);
    font-size: 1rem;
  }
  .danger,
  .err {
    color: var(--danger);
  }
  .err {
    margin: 0;
    font-size: 0.92rem;
  }
</style>
