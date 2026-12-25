<script lang="ts">
  // Things needed rarely: a row each, with its present state. Details open on their own.
  import Icon from './Icon.svelte';
  import Remote from './Remote.svelte';
  import type { PhoneLink } from '../lib/applink';
  import type { Device } from '../lib/device.svelte';
  import type { Updater } from '../lib/updater.svelte';
  import { t } from '../lib/i18n';

  let {
    device,
    updater,
    phone,
    inApp,
    away,
    share,
    fullUi,
    onshare,
    onupdate,
    ontogether,
    onforget,
  }: {
    device: Device;
    updater: Updater;
    phone: PhoneLink | null;
    inApp: boolean;
    /** Through the relay: what is allowed only at home is not shown. */
    away: boolean;
    /** Sharing works: signed in and the decoration is in the account. */
    share: boolean;
    fullUi: string | null;
    onshare: (view: 'people' | 'lock') => void;
    onupdate: () => void;
    /** Set when the home screen has no "control together" row (no other decoration found). */
    ontogether: (() => void) | null;
    onforget: () => void;
  } = $props();

  const pk = $derived(device.info?.perkuno);
  const people = $derived(pk?.remote?.phones ?? 0);
  let busy = $state(false);

  async function unlink() {
    if (!confirm(t('unlinkAsk'))) return;
    busy = true;
    if (await device.unlinkAll()) phone?.unlinked();
    busy = false;
  }
</script>

{#if pk?.remote && (!away || inApp)}
  <section class="section" aria-labelledby="who-h">
    <h2 id="who-h">{t('setWho')}</h2>
    <div class="grp">
      {#if !away}<Remote {device} {phone} />{/if}
      {#if inApp}
        <button class="rw" data-act="share" aria-haspopup="dialog" disabled={!share} onclick={() => onshare('people')}>
          <span class="nm">{t('people')}<small>{!share ? t('peopleNeed') : people > 1 ? t('peopleN', { n: people - 1 }) : t('peopleMe')}</small></span>
          {#if share}<Icon name="right" size={18} />{/if}
        </button>
        {#if share && pk.lock}
          <button class="rw" data-act="lock" aria-haspopup="dialog" onclick={() => onshare('lock')}>
            <span class="nm">{t('lockTitle')}<small>{pk.lock.on ? t('lockIsOn') : t('lockIsOff')}</small></span>
            <Icon name="right" size={18} />
          </button>
        {/if}
      {/if}
    </div>
  </section>
{/if}

{#if updater.supported || pk?.model || ontogether}
  <section class="section" aria-labelledby="dev-h">
    <h2 id="dev-h">{t('setDevice')}</h2>
    <div class="grp">
      {#if updater.supported}
        <div class="rw upd-row">
          <span class="nm">{t('upd')} {pk?.fw}
            <small data-upd="status" role="status">
              {#if updater.check === 'checking'}{t('updChecking')}
              {:else if updater.check === 'latest'}{t('updLatest')}
              {:else if updater.check === 'failed'}{t('updFailed')}
              {:else if updater.manifest}{t('updAvailable', { v: updater.manifest.fw })}{/if}
            </small>
          </span>
          {#if updater.manifest}
            <button class="chip primary" data-act="update" onclick={onupdate}>{t('updShow')}</button>
          {:else}
            <button class="chip" data-act="check" disabled={updater.check === 'checking'} onclick={() => updater.run()}>{t('updCheck')}</button>
          {/if}
        </div>
      {/if}
      {#if pk?.model}
        <div class="rw"><span class="nm">{t('model')}<small data-model={pk.model.code}>{pk.model.name} · {pk.model.code}</small></span></div>
      {/if}
      {#if ontogether}
        <button class="rw" data-act="sync" aria-haspopup="dialog" onclick={ontogether}>
          <span class="nm">{t('togetherShort')}<small>{t('noOthers')}</small></span>
          <Icon name="right" size={18} />
        </button>
      {/if}
    </div>
  </section>
{/if}

{#if !away && !inApp}
  <nav class="grp" aria-label="WLED">
    <a class="rw" href={device.base + '/settings'}><span class="nm">{t('advanced')}</span><Icon name="right" size={18} /></a>
    {#if fullUi}<a class="rw" href={fullUi}><span class="nm">{t('fullWled')}</span><Icon name="right" size={18} /></a>{/if}
  </nav>
{/if}

{#if away}
  <div class="grp"><button class="rw danger" data-act="forget" onclick={onforget}>{t(inApp ? 'rForgetAcc' : 'rForget')}</button></div>
{:else if pk?.remote?.on && people > 0}
  <div class="grp"><button class="rw danger" data-act="unlink" disabled={busy} onclick={unlink}>{t('unlinkAll')}</button></div>
{/if}

<p class="note ver">WLED {device.info?.ver ?? ''} · UI {__APP_VERSION__}</p>

<style>
  .danger {
    color: var(--danger);
  }
  .upd-row small {
    min-height: 1.2em;
  }
</style>
