<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Updater } from '../lib/updater.svelte';
  import type { Step } from '../lib/update';
  import { lang, t, type Key } from '../lib/i18n';

  let { updater, current }: { updater: Updater; current: string } = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  const STEPS: Step[] = ['download', 'verify', 'upload', 'reboot'];
  const at = $derived(updater.step ? STEPS.indexOf(updater.step) : -1);
  const done = $derived(updater.step === 'done');
  const notes = $derived(updater.manifest?.notes?.[lang] ?? updater.manifest?.notes?.en ?? '');

  export function open() {
    dialog?.showModal();
  }

  async function start() {
    if (await updater.install()) setTimeout(() => location.reload(), 1500); // load the new page from the decoration
  }
</script>

<!-- Closing is blocked while the firmware is being written. -->
<dialog bind:this={dialog} aria-labelledby="upd-h" oncancel={(e) => updater.busy && e.preventDefault()}>
  <div class="box">
    <h3 id="upd-h">{done ? t('updDone') : t('updTitle')}</h3>
    {#if updater.manifest}
      <p class="ver" data-upd="versions">{current} → <strong>{updater.manifest.fw}</strong></p>
      {#if notes && !updater.step}<p class="notes">{notes}</p>{/if}
    {/if}

    {#if updater.step}
      <ol class="steps" aria-live="polite">
        {#each STEPS as s, i (s)}
          <li class:now={i === at} class:ok={done || i < at} data-step={s}>
            <span class="mark">{#if done || i < at}<Icon name="check" size={16} />{/if}</span>{t(`upd_${s}` as Key)}
          </li>
        {/each}
      </ol>
      {#if !done}<p class="warn">{t('updKeepOn')}</p>{/if}
    {:else}
      {#if updater.error}<p class="err" role="alert" data-upd="error">{t(`updErr_${updater.error}` as Key)}</p>{/if}
      <p class="warn">{t('updBefore')}</p>
      <div class="actions">
        <button class="chip" onclick={() => dialog?.close()}>{t('cancel')}</button>
        <button class="chip primary" data-act="install" onclick={start}>{updater.error ? t('retry') : t('updNow')}</button>
      </div>
    {/if}
  </div>
</dialog>

<style>
  .box {
    display: grid;
    gap: var(--s4);
  }
  p {
    margin: 0;
  }
  .ver {
    font-size: 1.05rem;
  }
  .notes,
  .warn {
    color: var(--muted);
    font-size: 0.9rem;
  }
  .err {
    color: var(--danger);
    font-size: 0.92rem;
  }
  .steps {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--s3);
  }
  .steps li {
    display: flex;
    align-items: center;
    gap: var(--s3);
    color: var(--muted);
  }
  .steps .now,
  .steps .ok {
    color: var(--text);
  }
  .steps .now {
    font-weight: 650;
  }
  .mark {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: 1.5px solid var(--line);
    display: grid;
    place-items: center;
    flex: none;
  }
  .now .mark {
    border-color: var(--ink);
    border-top-color: transparent;
    animation: spin 0.9s linear infinite;
  }
  .ok .mark {
    border-color: var(--ink);
    background: var(--ink);
    color: var(--ink-on);
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--s2);
  }
</style>
