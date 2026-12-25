<script lang="ts">
  // The one window for changing the light. Every change shows on the decoration at once.
  //   tune()   what shines now. A ready look: "Done" keeps what you see, "Save scene" also stores it as a new scene.
  //            One of the owner's own scenes: "Save" stores it over itself, "Cancel" puts the light back.
  //   create() a new scene from what shines now; "Cancel" puts the light back.
  import { tick } from 'svelte';
  import Icon from './Icon.svelte';
  import Tune from './Tune.svelte';
  import type { Before, Device } from '../lib/device.svelte';
  import { freePresetId, presetList } from '../lib/catalog';
  import { t } from '../lib/i18n';

  let { device, lookName }: { device: Device; lookName: string } = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  let field: HTMLInputElement | undefined = $state();
  let isOpen = $state(false);
  let title = $state('');
  let name = $state('');
  let naming = $state(false); // the name field is shown
  let own = $state<number | null>(null); // preset id of the own scene being changed
  let fresh = $state(false);
  let startFx = $state(-1);
  let before: Before | null = null;
  let saving = $state(false);
  let error = $state('');

  const canNew = $derived(freePresetId(device.presets) > 0);
  const keeps = $derived(own === null && !fresh); // leaving the window keeps the light as it is

  function show(heading: string) {
    title = heading;
    error = '';
    before = device.snapshot();
    startFx = device.seg?.fx ?? -1;
    isOpen = true;
    dialog?.showModal();
  }
  export function tune() {
    const id = Number(/^p:(\d+)$/.exec(device.look)?.[1] ?? -1);
    const p = presetList(device.presets).find((x) => x.id === id && !x.playlist); // a playlist must not be saved over by one look
    own = p?.id ?? null;
    fresh = false;
    naming = !!p;
    name = p?.name ?? '';
    show(p ? t('seEdit') : t('tuneTitle', { n: lookName }));
  }
  export function create() {
    own = null;
    fresh = true;
    naming = true;
    name = '';
    show(t('seNew'));
  }
  async function askName() {
    name = t('seCopyName', { n: lookName });
    naming = true;
    await tick();
    field?.focus();
    field?.select();
  }

  function close() {
    before = null;
    isOpen = false;
    dialog?.close();
  }
  function leave() {
    if (!keeps) device.restore(before);
    close();
  }

  async function save(asNew = false) {
    if (saving) return;
    if (!name.trim()) return void (error = t('seNameNeeded'));
    saving = true;
    error = '';
    const id = await device.savePreset(name, asNew ? undefined : (own ?? undefined));
    saving = false;
    if (id < 0) return void (error = t('seSaveFailed'));
    device.applyPreset(id); // the saved scene is what shines now, so the star and "Tune" belong to it
    close();
  }

  async function remove() {
    if (own === null || !confirm(t('deleteAsk', { n: name }))) return;
    saving = true;
    await device.deletePreset(own);
    saving = false;
    device.restore(before, own);
    close();
  }
</script>

<dialog bind:this={dialog} class="sheet" aria-labelledby="tn-h" data-sheet="tuner" data-mode={own !== null ? 'own' : fresh ? 'new' : 'tune'} oncancel={(e) => (e.preventDefault(), leave())}>
  <div class="head">
    <div class="who">
      <!-- svelte-ignore a11y_autofocus -->
    <h3 id="tn-h" tabindex="-1" autofocus>{title}</h3>
      <p class="note">{t('tuneLive')}</p>
    </div>
    <button class="chip" data-act="se-leave" disabled={saving} onclick={leave}>{keeps ? t('done') : t('cancel')}</button>
  </div>

  {#if naming}
    <form class="name" onsubmit={(e) => (e.preventDefault(), void save())}>
      <input bind:this={field} data-field="se-name" aria-label={t('sceneName')} bind:value={name} maxlength="32" placeholder={t('seNamePh')} enterkeyhint="done" />
      <button class="chip primary" data-act="se-save" disabled={saving || !name.trim() || (own === null && !canNew)}>{t('save')}</button>
    </form>
    {#if error}<p class="err" role="alert">{error}</p>{/if}
  {/if}

  <div class="body">
    {#if isOpen}<Tune {device} {startFx} />{/if}
  </div>

  {#if own !== null}
    <div class="foot">
      <button class="chip del" data-act="se-delete" disabled={saving} onclick={remove}><Icon name="trash" size={18} />{t('delete')}</button>
      {#if canNew}<button class="chip" data-act="se-copy" disabled={saving || !name.trim()} onclick={() => save(true)}>{t('seSaveCopy')}</button>{/if}
    </div>
  {:else if keeps && !naming}
    <div class="foot">
      <button class="chip" data-act="reset" onclick={() => device.resetLook()}>{t('reset')}</button>
      {#if canNew}<button class="chip primary" data-act="save-scene" onclick={askName}>{t('saveScene')}</button>{/if}
    </div>
  {/if}
</dialog>

<style>
  .sheet {
    width: min(560px, 100vw);
    max-width: 100vw;
    height: calc(100dvh - max(40px, var(--sa-top) + 12px));
    max-height: none;
    margin: auto auto 0;
    padding: 0;
    border: 0;
    border-radius: var(--r-l) var(--r-l) 0 0;
  }
  .sheet[open] {
    display: flex;
    flex-direction: column;
  }
  .head,
  .name,
  .foot {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--s3);
    padding: var(--s4) var(--pad) var(--s3);
  }
  .who {
    flex: 1;
    min-width: 0;
  }
  h3 {
    font-size: 1.18rem;
    font-weight: 650;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }
  .name {
    padding-top: 0;
  }
  .name input {
    flex: 1;
    min-width: 0;
    min-height: 48px;
    padding: 0 var(--s3);
    border: 1px solid var(--ink);
    border-radius: var(--r-s);
    background: var(--surface);
    font-size: 1rem;
  }
  .err {
    margin: 0;
    padding: 0 var(--pad) var(--s2);
    color: var(--danger);
    font-size: 0.92rem;
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--s3) var(--pad) var(--s5);
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: var(--s5);
  }
  .foot {
    padding: var(--s3) var(--pad) max(var(--s4), var(--sa-bottom));
    border-top: 1px solid var(--line);
  }
  .foot .chip {
    flex: 1;
  }
  .foot .del {
    flex: none;
    color: var(--danger);
  }
</style>
