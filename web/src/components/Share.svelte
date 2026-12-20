<script lang="ts">
  // Sharing a decoration with family members and the owner's "Only my account" lock (phone app only).
  // Who may do what is decided by the relay (relay/server.mjs); this sheet only shows it and asks.
  import Icon from './Icon.svelte';
  import type { Share } from '../lib/applink';
  import type { Members } from '../lib/account';
  import { t } from '../lib/i18n';

  let { share }: { share: Share } = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  let data = $state<Members | null>(null);
  let loading = $state(false);
  let email = $state('');
  let busy = $state(false);
  let msg = $state<string | null>(null);

  export async function open() {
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
</script>

<dialog bind:this={dialog} aria-labelledby="sh-h" data-sheet="share" onclick={(e) => e.target === dialog && dialog?.close()}>
  <div class="head">
    <h3 id="sh-h">{t('shTitle')}</h3>
    <button class="icon-btn" aria-label={t('close')} onclick={() => dialog?.close()}><Icon name="close" size={22} /></button>
  </div>

  {#if loading && !data}
    <p class="note" role="status"><span class="spinner" aria-hidden="true"></span>{t('loading')}</p>
  {:else if data}
    <div class="list" data-members={data.members.length}>
      {#each data.members as m (m.id)}
        <div class="row" data-member={m.email}>
          <span class="nm">{m.email || '—'}{#if m.me}<em> · {t('shYou')}</em>{/if}<small>{m.role === 'owner' ? t('shOwner') : t('shMember')}</small></span>
          {#if m.me || m.role !== 'owner'}
            <button class="linkish" data-act={m.me ? 'leave' : 'remove'} disabled={busy} onclick={() => remove(m.id, m.email, m.me)}>{m.me ? t('shLeave') : t('shRemove')}</button>
          {/if}
        </div>
      {/each}
      {#each data.invites as mail (mail)}
        <div class="row" data-invite={mail}>
          <span class="nm">{mail}<small>{t('shInvited')}</small></span>
          <button class="linkish" data-act="cancel" disabled={busy} onclick={() => cancel(mail)}>{t('shCancel')}</button>
        </div>
      {/each}
    </div>

    <form class="invite" novalidate onsubmit={invite}>
      <label for="sh-email">{t('shInviteLabel')}</label>
      <div class="line">
        <input id="sh-email" type="email" autocomplete="off" autocapitalize="off" spellcheck="false" bind:value={email} placeholder="vardas@pastas.lt" />
        <button class="chip primary" data-act="invite" disabled={busy || !email.trim()}>{t('shInviteBtn')}</button>
      </div>
      <p class="note">{t('shInviteHint')}</p>
    </form>

    <div class="lock">
      <Icon name="lock" size={22} />
      <span class="nm">{t('lockTitle')}<small>{owner ? t('lockHint') : t('lockOwnerOnly')}</small></span>
      <button class="switch" role="switch" data-sw="lock" aria-checked={data.locked} aria-label={t('lockTitle')} disabled={busy || !owner} onclick={toggleLock}></button>
    </div>
    {#if owner}<p class="note">{t('lockReset')}</p>{/if}
  {:else}
    <p class="note" role="alert">{t('shFailed')}</p>
  {/if}
  {#if msg}<p class="err" role="alert">{msg}</p>{/if}
</dialog>

<style>
  dialog[open] {
    display: grid;
    gap: var(--s4);
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h3 {
    margin: 0;
    font-size: 1.1rem;
    font-weight: 600;
  }
  .list {
    display: grid;
  }
  .row,
  .lock {
    display: flex;
    align-items: center;
    gap: var(--s3);
    padding: var(--s3) 0;
    border-bottom: 1px solid var(--line);
  }
  .nm {
    flex: 1;
    min-width: 0;
    display: grid;
    overflow-wrap: anywhere;
  }
  .nm em {
    font-style: normal;
    color: var(--muted);
  }
  small {
    color: var(--muted);
    font-size: 0.82rem;
  }
  .invite {
    display: grid;
    gap: var(--s2);
  }
  .invite label {
    font-size: 0.86rem;
    color: var(--muted);
  }
  .line {
    display: flex;
    gap: var(--s2);
  }
  .line input {
    flex: 1;
    min-width: 0;
    min-height: 44px;
    padding: 0 var(--s3);
    border: 1px solid var(--line);
    border-radius: var(--r-s);
    font: inherit;
    background: var(--surface);
    color: var(--text);
  }
  .lock {
    border-bottom: none;
  }
  .note {
    margin: 0;
    color: var(--muted);
    font-size: 0.86rem;
    display: flex;
    gap: var(--s2);
    align-items: center;
  }
  .err {
    margin: 0;
    color: var(--danger);
    font-size: 0.9rem;
  }
  .linkish {
    background: none;
    border: none;
    color: var(--text);
    text-decoration: underline;
    font: inherit;
    font-size: 0.88rem;
    padding: var(--s2);
    min-height: 44px;
    cursor: pointer;
  }
  .spinner {
    width: 16px;
    height: 16px;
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
