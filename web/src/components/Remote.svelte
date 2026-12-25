<script lang="ts">
  import type { PhoneLink } from '../lib/applink';
  import type { Device } from '../lib/device.svelte';
  import { t } from '../lib/i18n';

  // `phone` is set inside the phone app: it links the signed-in account itself. On the decoration's own page
  // (browser) there is nothing to link – it explains how to do it in the app (the old QR/phone-token way is retired).
  let { device, phone = null }: { device: Device; phone?: PhoneLink | null } = $props();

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
</script>

{#if r}
  <div class="remote" data-remote={r.on ? (r.conn ? 'ready' : 'connecting') : 'off'} data-phone={r.on && phone ? (!phone.signedIn ? 'signed-out' : phone.linked ? 'linked' : phone.state) : undefined}>
    <div class="rw">
      <span class="nm">{t('remoteTitle')}
        <small role="status">{!r.on ? t('remoteDesc') : !r.conn ? t('remoteConnecting') : phone ? t('remoteReady') : `${t('remoteReady')} · ${t('remotePhones', { n: r.phones })}`}</small>
      </span>
      <button class="switch" role="switch" data-sw="remote" aria-checked={r.on} aria-label={t('remoteTitle')} disabled={busy} onclick={toggle}></button>
    </div>
    {#if r.on && phone && !(phone.signedIn && phone.linked)}
      <div class="rw ask">
        <span class="nm" role="status">{!phone.signedIn ? t('aNeedAccount') : phone.state === 'busy' ? t('aLinking') : phone.state === 'failed' ? t('aLinkFail') : t('aNotLinked')}</span>
        {#if !phone.signedIn}
          <button class="chip primary" data-act="sign-in" onclick={phone.signIn}>{t('aSignIn')}</button>
        {:else}
          <button class="chip primary" data-act="link-this" disabled={busy || !r.conn || phone.state === 'busy'} onclick={phone.link}>{t('aLinkThis')}</button>
        {/if}
      </div>
    {:else if r.on && !phone}
      <div class="rw ask">
        <span class="nm">{t('laWhy')}</span>
        <button class="chip primary" data-act="link-account" onclick={() => dialog?.showModal()}>{t('aLinkThis')}</button>
      </div>
    {/if}
  </div>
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
  .ask .nm {
    color: var(--muted);
    font-size: 0.88rem;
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
