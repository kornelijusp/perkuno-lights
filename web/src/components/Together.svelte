<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Device } from '../lib/device.svelte';
  import { t } from '../lib/i18n';

  let { device, onpick }: { device: Device; onpick: (base: string) => void } = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  let busy = $state(false);

  export function open() {
    void device.loadPeers();
    dialog?.showModal();
  }

  async function run(fn: () => Promise<void>) {
    busy = true;
    await fn();
    busy = false;
  }

  function go(base: string) {
    dialog?.close();
    onpick(base);
  }
  // locked decoration: WLED's own discovery is closed, the relay lists the owner's decorations (perkuno_lock.cpp)
  const lock = $derived(!!device.info?.perkuno?.lock?.on);
  const lockPeers = $derived(device.info?.perkuno?.lock?.peers ?? 0);
</script>

<dialog bind:this={dialog} aria-labelledby="tog-h" onclick={(e) => e.target === dialog && dialog?.close()}>
  <div class="head">
    <!-- svelte-ignore a11y_autofocus -->
    <h3 id="tog-h" tabindex="-1" autofocus>{t('devices')}</h3>
    <button class="icon-btn" aria-label={t('close')} onclick={() => dialog?.close()}><Icon name="close" size={22} /></button>
  </div>

  {#if device.peers.length || lockPeers}
    <div class="all">
      <Icon name="link" size={22} />
      <span class="nm">{t('togetherAll')}<small>{t('togetherAllHint')}</small></span>
      <button
        class="switch"
        role="switch"
        data-sw="together"
        aria-checked={device.syncOn}
        aria-label={t('togetherAll')}
        disabled={busy}
        onclick={() => run(() => device.setTogether(!device.syncOn))}
      ></button>
    </div>
  {/if}

  <div class="list">
    <div class="item-wrap">
      <div class="item" aria-current="true">
        <span class="ic"><Icon name="sparkle" size={20} /></span>
        <span class="nm">{device.name}<small>{t('thisOne')} · {device.state?.on ? t('stateOn') : t('stateOff')}</small></span>
      </div>
    </div>
    {#each device.peers as p (p.ip)}
      <div class="item-wrap">
        <button class="item" data-peer={p.ip} onclick={() => go(p.base)}>
          <span class="ic"><Icon name={p.ok ? 'sparkle' : 'offline'} size={20} /></span>
          <span class="nm">
            {p.name}
            <small>{!p.ok ? t('unreachable') : `${device.syncOn && p.linked ? t('linked') : t('separate')} · ${p.on ? t('stateOn') : t('stateOff')}`}</small>
          </span>
        </button>
        {#if device.syncOn && p.ok}
          <button
            class="switch"
            role="switch"
            data-sw="peer"
            aria-checked={p.linked}
            aria-label={t('followPeer', { n: p.name })}
            disabled={busy}
            onclick={() => run(() => device.setPeerLinked(p, !p.linked))}
          ></button>
        {/if}
      </div>
    {/each}
  </div>

  {#if lock}
    <p class="note" data-note="lock-sync">{t('lockSyncNote', { n: lockPeers })}</p>
  {/if}
  {#if device.peers.length}
    <p class="note">{t('togetherNote')}</p>
    <button class="chip off" data-act="alloff" disabled={busy} onclick={() => run(() => device.allOff())}><Icon name="power" size={18} />{t('allOff')}</button>
  {:else if !lockPeers}
    <p class="note">{t('noOthers')}</p>
  {/if}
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
  .all {
    display: flex;
    align-items: center;
    gap: var(--s3);
    padding: var(--s3) var(--s4);
    border: 1px solid var(--line);
    border-radius: var(--r-m);
    background: var(--surface);
  }
  .all .nm {
    flex: 1;
  }
  .nm small {
    display: block;
    color: var(--muted);
    font-size: 0.8rem;
  }
  .note {
    margin: 0;
    color: var(--muted);
    font-size: 0.86rem;
  }
  .off {
    justify-self: stretch;
  }
</style>
