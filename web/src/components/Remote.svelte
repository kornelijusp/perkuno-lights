<script lang="ts">
  import type { Device } from '../lib/device.svelte';
  import { t } from '../lib/i18n';

  interface Phone {
    signedIn: boolean;
    signIn: () => void;
    linked: boolean;
    state: 'idle' | 'busy' | 'failed';
    link: () => void;
    switched: (on: boolean) => void;
    unlinked: () => void;
  }
  // `phone` is set inside the phone app: it links the signed-in account itself. On the decoration's own page
  // (browser) there is nothing to link – it explains how to do it in the app (the old QR/phone-token way is retired).
  let { device, phone = null }: { device: Device; phone?: Phone | null } = $props();

  const r = $derived(device.info?.perkuno?.remote);
  let busy = $state(false);
  let dialog: HTMLDialogElement | undefined = $state();

  // While the switch is on but the link is not up yet, keep reading the status.
  $effect(() => {
    if (!r?.on || r.conn) return;
    const id = setInterval(() => void device.refreshInfo(), 3000);
    return () => clearInterval(id);
  });

  async function toggle() {
    busy = true;
    const on = !r?.on;
    if (await device.setRemote(on)) phone?.switched(on);
    busy = false;
  }

  async function unlink() {
    if (!confirm(t('unlinkAsk'))) return;
    busy = true;
    if (await device.unlinkAll()) phone?.unlinked();
    busy = false;
  }
</script>

{#if r}
  <section class="remote" data-remote={r.on ? (r.conn ? 'ready' : 'connecting') : 'off'}>
    <div class="head">
      <span class="nm">{t('remoteTitle')}
        <small role="status">{r.on ? (r.conn ? `${t('remoteReady')} · ${t('remotePhones', { n: r.phones })}` : t('remoteConnecting')) : ''}</small>
      </span>
      <button class="switch" role="switch" data-sw="remote" aria-checked={r.on} aria-label={t('remoteTitle')} disabled={busy} onclick={toggle}></button>
    </div>
    {#if !r.on}
      <p class="note">{t('remoteDesc')}</p>
    {:else}
      {#if phone}
        <p class="note" role="status" data-phone={!phone.signedIn ? 'signed-out' : phone.linked ? 'linked' : phone.state}>
          {!phone.signedIn ? t('aNeedAccount') : phone.linked ? t('aLinked') : phone.state === 'busy' ? t('aLinking') : phone.state === 'failed' ? t('aLinkFail') : ''}
        </p>
      {/if}
      <div class="acts">
        {#if phone && !phone.signedIn}
          <button class="chip primary" data-act="sign-in" onclick={phone.signIn}>{t('aSignIn')}</button>
        {:else if phone && !phone.linked}
          <button class="chip primary" data-act="link-this" disabled={busy || !r.conn || phone.state === 'busy'} onclick={phone.link}>{t('aLinkThis')}</button>
        {:else if !phone}
          <button class="chip primary" data-act="link-account" onclick={() => dialog?.showModal()}>{t('aLinkThis')}</button>
        {/if}
        {#if r.phones > 0}<button class="chip" data-act="unlink" disabled={busy} onclick={unlink}>{t('unlinkAll')}</button>{/if}
      </div>
    {/if}
  </section>
{/if}

<dialog bind:this={dialog} aria-labelledby="la-h" data-sheet="link-account" onclick={(e) => e.target === dialog && dialog?.close()}>
  <div class="box">
    <h3 id="la-h">{t('aLinkThis')}</h3>
    <ol class="steps">
      <li>{t('laStep1')}</li>
      <li>{t('laStep2')}</li>
      <li>{t('laStep3')}</li>
    </ol>
    <p class="note">{t('laFamily')}</p>
    <div class="actions"><button class="chip" data-act="link-account-close" onclick={() => dialog?.close()}>{t('close')}</button></div>
  </div>
</dialog>

<style>
  .steps {
    margin: 0;
    padding-left: 1.3em;
    display: grid;
    gap: var(--s2);
    line-height: 1.45;
  }
  .remote {
    display: grid;
    gap: var(--s3);
    padding: var(--s4) 0;
    border-top: 1px solid var(--line);
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--s3);
  }
  .nm {
    flex: 1;
    min-width: 0;
    font-size: 0.92rem;
  }
  .nm small {
    display: block;
    color: var(--muted);
    font-size: 0.82rem;
    min-height: 1.2em;
  }
  .note {
    margin: 0;
    color: var(--muted);
    font-size: 0.86rem;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  .box {
    display: grid;
    gap: var(--s4);
  }
  .actions {
    display: flex;
    justify-content: flex-end;
  }
</style>
