<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Device } from '../lib/device.svelte';
  import { t } from '../lib/i18n';

  let { device, onpick }: { device: Device; onpick: (base: string) => void } = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  export function open() {
    void device.loadNodes();
    dialog?.showModal();
  }

  interface Row {
    name: string;
    base: string;
    addr: string;
    current: boolean;
  }
  const rows = $derived.by(() => {
    const list: Row[] = [
      { name: device.name, base: device.base, addr: device.info?.ip || location.host, current: true },
    ];
    if (device.base) list.push({ name: location.hostname, base: '', addr: location.host, current: false });
    for (const n of device.nodes) {
      const base = `http://${n.ip}`;
      if (list.some((r) => r.base === base || r.addr === n.ip)) continue;
      list.push({ name: n.name || n.ip, base, addr: n.ip, current: false });
    }
    return list;
  });

  function pick(r: Row) {
    dialog?.close();
    if (!r.current) onpick(r.base);
  }
</script>

<dialog bind:this={dialog} aria-labelledby="dev-h">
  <div class="head">
    <h2 id="dev-h">{t('devices')}</h2>
    <button class="x" aria-label={t('close')} onclick={() => dialog?.close()}><Icon name="close" /></button>
  </div>
  <ul>
    {#each rows as r (r.base + r.addr)}
      <li>
        <button class="row" aria-current={r.current ? 'true' : undefined} onclick={() => pick(r)}>
          <span class="dot" aria-hidden="true"></span>
          <span class="txt"><span class="nm">{r.name}</span><span class="ip">{r.addr}</span></span>
          {#if r.current}<Icon name="check" />{/if}
        </button>
      </li>
    {/each}
  </ul>
  {#if rows.length < 2}<p class="none">{t('noOthers')}</p>{/if}
</dialog>

<style>
  dialog {
    border: 1px solid var(--border);
    border-radius: var(--r-l);
    background: var(--surface);
    color: var(--text);
    padding: var(--s4);
    width: min(94vw, 420px);
    max-height: 80vh;
  }
  dialog::backdrop {
    background: rgba(0, 0, 0, 0.55);
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: var(--s2);
  }
  .x {
    width: 44px;
    height: 44px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    color: var(--muted);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--s1);
  }
  .row {
    width: 100%;
    min-height: 56px;
    display: flex;
    align-items: center;
    gap: var(--s3);
    padding: var(--s2) var(--s3);
    border-radius: var(--r-m);
    text-align: left;
  }
  .row:hover,
  .row[aria-current='true'] {
    background: var(--surface-2);
  }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--glow);
    flex: none;
  }
  .txt {
    display: grid;
    flex: 1;
    min-width: 0;
  }
  .nm {
    font-weight: 650;
  }
  .ip {
    font-size: 0.82rem;
    color: var(--muted);
  }
  .none {
    color: var(--muted);
    font-size: 0.9rem;
    margin: var(--s3) var(--s2) var(--s1);
  }
</style>
