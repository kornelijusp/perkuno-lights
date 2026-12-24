<script lang="ts">
  // Scene editor: make a new scene or change one of your own. Every change shows on the decoration at once;
  // "Save" stores it as a WLED preset (the same id when editing), "Cancel" puts back what was there before.
  import Icon from './Icon.svelte';
  import Slider from './Slider.svelte';
  import Tune from './Tune.svelte';
  import type { Before, Device } from '../lib/device.svelte';
  import { freePresetId, resolveEffects } from '../lib/catalog';
  import { lang, t } from '../lib/i18n';

  let { device }: { device: Device } = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  let name = $state('');
  let editing = $state<number | null>(null); // preset id of an own scene being changed
  let before: Before | null = null;
  let saving = $state(false);
  let error = $state('');

  const effects = $derived(resolveEffects(device.effects, device.hasSound));
  const fx = $derived(device.seg?.fx ?? 0);
  const canNew = $derived(freePresetId(device.presets) > 0);

  /**
   * New scene starting from what shows now. `startName`: e.g. a ready scene's name for a copy; `was`: the look from before
   * that ready scene was switched on, which "Cancel" brings back.
   */
  export function create(startName = '', was: Before | null = device.snapshot()) {
    editing = null;
    name = startName;
    before = was;
    error = '';
    dialog?.showModal();
  }
  /** Change one of the owner's own scenes: it is shown on the decoration first. */
  export async function edit(id: number) {
    editing = id;
    name = String(device.presets[String(id)]?.n ?? '');
    before = device.snapshot();
    device.applyPreset(id);
    await new Promise((r) => setTimeout(r, 400)); // the decoration answers over the socket with the scene's values
    error = '';
    dialog?.showModal();
  }
  function cancel() {
    device.restore(before);
    before = null;
    dialog?.close();
  }

  async function save(asNew = false) {
    if (!name.trim()) return void (error = t('seNameNeeded'));
    saving = true;
    const id = await device.savePreset(name, asNew ? undefined : (editing ?? undefined));
    saving = false;
    if (id < 0) return void (error = t('seSaveFailed'));
    before = null;
    dialog?.close();
  }

  async function remove() {
    if (editing === null || !confirm(t('deleteAsk', { n: name }))) return;
    await device.deletePreset(editing);
    device.restore(before, editing);
    before = null;
    dialog?.close();
  }
</script>

<dialog bind:this={dialog} class="editor" aria-labelledby="se-h" data-sheet="scene-editor" oncancel={(e) => (e.preventDefault(), cancel())}>
  <div class="top">
    <button class="icon-btn" data-act="se-cancel" aria-label={t('cancel')} onclick={cancel}><Icon name="close" size={22} /></button>
    <h3 id="se-h">{editing !== null ? t('seEdit') : t('seNew')}</h3>
    {#if editing !== null}<button class="icon-btn del" data-act="se-delete-top" aria-label={t('delete')} onclick={remove}><Icon name="trash" size={22} /></button>{/if}
    <button class="chip primary" data-act="se-save" disabled={saving || !name.trim() || (editing === null && !canNew)} onclick={() => save()}>{t('save')}</button>
  </div>

  <div class="body">
    <label class="field">
      <span>{t('sceneName')}</span>
      <input data-field="se-name" bind:value={name} maxlength="32" placeholder={t('seNamePh')} />
    </label>

    <section class="section" aria-labelledby="se-fx">
      <div class="section-head"><h2 id="se-fx">{t('effects')}</h2></div>
      <div class="fxs">
        {#each effects as e (e.id)}
          <button class="fx" data-fx={e.def.name} aria-pressed={fx === e.id} onclick={() => device.setEffect(e.id)}>
            <Icon name={e.def.icon} size={20} /><span>{lang === 'lt' ? e.def.lt : e.def.en}</span>
          </button>
        {/each}
      </div>
    </section>

    <section class="section">
      <Slider
        icon="sun"
        name="bri"
        label={t('brightness')}
        value={device.state?.bri ?? 128}
        max={255}
        text={`${Math.round(((device.state?.bri ?? 128) / 255) * 100)} %`}
        oninput={(v, final) => device.setBrightness(Math.max(1, v), final)}
      />
    </section>

    <Tune {device} lookName={name} embedded />

    {#if error}<p class="err" role="alert">{error}</p>{/if}
    <p class="note">{t('seLive')}</p>

    <div class="foot">
      {#if editing !== null}
        {#if canNew}<button class="chip" data-act="se-copy" disabled={saving || !name.trim()} onclick={() => save(true)}><Icon name="plus" size={18} />{t('seSaveCopy')}</button>{/if}
        <button class="chip off" data-act="se-delete" onclick={remove}><Icon name="trash" size={18} />{t('delete')}</button>
      {/if}
    </div>
  </div>
</dialog>

<style>
  .editor[open] {
    width: min(560px, 100vw);
    max-width: 100vw;
    height: 100dvh;
    max-height: 100dvh;
    margin: 0 auto;
    padding: 0;
    border-radius: 0;
    display: grid;
    grid-template-rows: auto 1fr;
  }
  .top {
    display: flex;
    align-items: center;
    gap: var(--s3);
    padding: max(var(--s3), var(--sa-top)) var(--s4) var(--s3);
    border-bottom: 1px solid var(--line);
  }
  .del {
    color: var(--danger);
  }
  h3 {
    flex: 1;
    margin: 0;
    font-size: 1.05rem;
    font-weight: 600;
  }
  .body {
    overflow-y: auto;
    padding: var(--s4) var(--s5) calc(var(--s6) + var(--sa-bottom));
    display: grid;
    gap: var(--s5);
    align-content: start;
  }
  .field {
    display: grid;
    gap: var(--s2);
    font-size: 0.9rem;
    color: var(--muted);
  }
  .field input {
    min-height: 48px;
    border: 0;
    border-bottom: 1.5px solid var(--ink);
    background: none;
    color: var(--text);
    font: inherit;
    font-size: 1.15rem;
  }
  .fxs {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
    gap: var(--s2);
  }
  .fx {
    display: flex;
    align-items: center;
    gap: var(--s2);
    min-height: 48px;
    padding: 0 var(--s3);
    border: 1px solid var(--line);
    border-radius: var(--r-s);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 0.9rem;
    text-align: left;
    cursor: pointer;
  }
  .fx[aria-pressed='true'] {
    border-color: var(--ink);
    box-shadow: inset 0 0 0 1px var(--ink);
  }
  .note {
    margin: 0;
    color: var(--muted);
    font-size: 0.84rem;
  }
  .err {
    margin: 0;
    color: var(--danger);
  }
  .foot {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
</style>
