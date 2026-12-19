<script lang="ts">
  import qrcode from 'qrcode-generator';
  import type { Device } from '../lib/device.svelte';
  import { pairLink } from '../lib/remote';
  import { t } from '../lib/i18n';

  let { device }: { device: Device } = $props();

  const r = $derived(device.info?.perkuno?.remote);
  let busy = $state(false);
  let dialog: HTMLDialogElement | undefined = $state();
  let pairing = $state<'idle' | 'wait' | 'shown' | 'failed'>('idle');
  let link = $state('');
  let left = $state(0); // minutes the code stays valid

  // While the switch is on but the link is not up yet, keep reading the status.
  $effect(() => {
    if (!r?.on || r.conn) return;
    const id = setInterval(() => void device.refreshInfo(), 3000);
    return () => clearInterval(id);
  });

  const qr = $derived.by(() => {
    if (!link) return null;
    const q = qrcode(0, 'M');
    q.addData(link);
    q.make();
    const n = q.getModuleCount();
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return { n, d };
  });

  async function toggle() {
    busy = true;
    await device.setRemote(!r?.on);
    busy = false;
  }

  async function pair() {
    pairing = 'wait';
    link = '';
    dialog?.showModal();
    const code = await device.requestPair();
    const now = device.info?.perkuno?.remote;
    if (!code || !now?.link) {
      pairing = 'failed';
      return;
    }
    link = pairLink(now.link, code);
    left = Math.max(1, Math.round((now.ttl ?? 600) / 60));
    pairing = 'shown';
  }

  function closed() {
    pairing = 'idle';
    link = ''; // the code is not kept on screen or in memory longer than needed
    void device.refreshInfo(); // the number of linked phones may have changed
  }

  async function unlink() {
    if (!confirm(t('unlinkAsk'))) return;
    busy = true;
    await device.unlinkAll();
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
      <div class="acts">
        <button class="chip primary" data-act="pair" disabled={busy || !r.conn} onclick={pair}>{t('pairBtn')}</button>
        {#if r.phones > 0}<button class="chip" data-act="unlink" disabled={busy} onclick={unlink}>{t('unlinkAll')}</button>{/if}
      </div>
    {/if}
  </section>
{/if}

<dialog bind:this={dialog} aria-labelledby="pair-h" onclose={closed}>
  <div class="box">
    <h3 id="pair-h">{t('pairBtn')}</h3>
    {#if pairing === 'wait'}
      <p class="note" role="status">{t('pairWait')}</p>
    {:else if pairing === 'failed'}
      <p class="err" role="alert">{t('pairFail')}</p>
    {:else if pairing === 'shown' && qr}
      <a class="chip primary go" data-act="pair-open" href={link} target="_blank" rel="noopener noreferrer">{t('pairThis')}</a>
      <p class="note">{t('pairAfter')}</p>
      <p class="note">{t('pairOther')}</p>
      <svg class="qr" viewBox="-2 -2 {qr.n + 4} {qr.n + 4}" role="img" aria-label="QR" shape-rendering="crispEdges">
        <rect x="-2" y="-2" width={qr.n + 4} height={qr.n + 4} fill="#fff" /><path d={qr.d} fill="#000" />
      </svg>
      <p class="note">{t('pairExpires', { m: left })} {t('pairWarn')}</p>
    {/if}
    <div class="actions"><button class="chip" data-act="pair-close" onclick={() => dialog?.close()}>{t('close')}</button></div>
  </div>
</dialog>

<style>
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
  .err {
    margin: 0;
    color: var(--danger);
    font-size: 0.92rem;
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
  .go {
    justify-content: center;
    text-decoration: none;
  }
  .qr {
    width: min(100%, 220px);
    justify-self: center;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
  }
</style>
