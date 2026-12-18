<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Device } from '../lib/device.svelte';
  import { SCENES, activeSceneId, presetList, freePresetId } from '../lib/catalog';
  import { lang, t } from '../lib/i18n';

  let { device }: { device: Device } = $props();

  const scenes = $derived(
    SCENES.filter((s) => (device.hasSound || !s.sound) && device.effects.includes(s.fx)),
  );
  const active = $derived(
    device.state && device.state.ps < 1 ? activeSceneId(device.state, device.effects, device.palettes) : null,
  );
  const presets = $derived(presetList(device.presets));
  const canSave = $derived(freePresetId(device.presets) > 0);

  let managing = $state(false);
  let dialog: HTMLDialogElement | undefined = $state();
  let newName = $state('');
  let saving = $state(false);

  const grad = (stops: string[]) => `linear-gradient(135deg, ${stops.join(', ')})`;

  function openSave() {
    newName = '';
    dialog?.showModal();
  }

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    saving = true;
    await device.savePreset(newName);
    saving = false;
    dialog?.close();
  }

  function remove(id: number, name: string) {
    if (confirm(t('deleteAsk', { n: name }))) void device.deletePreset(id);
  }
</script>

<section class="section" aria-labelledby="scenes-h">
  <div class="section-head">
    <h2 id="scenes-h"><Icon name="sparkle" size={18} />{t('scenes')}</h2>
  </div>
  <div class="grid">
    {#each scenes as s (s.id)}
      <button
        class="tile"
        style="background:{grad(s.preview)}"
        aria-pressed={active === s.id}
        onclick={() => device.applyScene(s)}
      >
        <span class="tile-name">{lang === 'lt' ? s.lt : s.en}</span>
        {#if s.sound}<span class="badge" aria-hidden="true"><Icon name="music" size={16} /></span>{/if}
        {#if active === s.id}<span class="tick" aria-hidden="true"><Icon name="check" size={16} /></span>{/if}
      </button>
    {/each}
  </div>

  <div class="section-head mine">
    <h2>{t('myScenes')}</h2>
    {#if presets.length}
      <button class="link-btn" onclick={() => (managing = !managing)}>{managing ? t('done') : t('manage')}</button>
    {/if}
  </div>
  <div class="grid">
    {#each presets as p (p.id)}
      <div class="tile-wrap">
        <button
          class="tile"
          style="background:{grad(p.preview)}"
          aria-pressed={device.state?.ps === p.id}
          onclick={() => (managing ? remove(p.id, p.name) : device.applyPreset(p.id))}
        >
          <span class="tile-name">{p.name}</span>
          {#if p.playlist}<span class="tile-note">{t('playlist')}</span>{/if}
          {#if device.state?.ps === p.id && !managing}<span class="tick" aria-hidden="true"><Icon name="check" size={16} /></span>{/if}
        </button>
        {#if managing}
          <button class="del" aria-label={`${t('delete')}: ${p.name}`} onclick={() => remove(p.id, p.name)}>
            <Icon name="trash" size={18} />
          </button>
        {/if}
      </div>
    {/each}
    {#if canSave && !managing}
      <button class="tile add" onclick={openSave}>
        <Icon name="plus" size={20} />
        <span>{t('saveCurrent')}</span>
      </button>
    {/if}
  </div>
</section>

<dialog bind:this={dialog} aria-labelledby="save-h">
  <form onsubmit={save}>
    <h2 id="save-h">{t('saveCurrent')}</h2>
    <label class="field">
      <span>{t('sceneName')}</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input bind:value={newName} maxlength="32" autofocus required />
    </label>
    <div class="actions">
      <button type="button" class="chip" onclick={() => dialog?.close()}>{t('cancel')}</button>
      <button type="submit" class="chip primary" disabled={saving || !newName.trim()}>{t('save')}</button>
    </div>
  </form>
</dialog>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: var(--s2);
  }
  .tile-wrap {
    position: relative;
    display: grid;
  }
  .tile {
    position: relative;
    min-height: 78px;
    border-radius: var(--r-m);
    padding: var(--s3);
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: flex-start;
    text-align: left;
    color: #fff;
    overflow: hidden;
    isolation: isolate;
    outline-offset: 3px;
  }
  .tile::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(to top, rgba(0, 0, 0, 0.55), rgba(0, 0, 0, 0) 70%);
    z-index: -1;
  }
  .tile[aria-pressed='true'] {
    outline: 2.5px solid var(--text);
  }
  .tile-name {
    font-weight: 700;
    font-size: 0.98rem;
    line-height: 1.2;
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.4);
  }
  .tile-note {
    font-size: 0.8rem;
    opacity: 0.9;
  }
  .badge,
  .tick {
    position: absolute;
    top: var(--s2);
    width: 26px;
    height: 26px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.35);
  }
  .badge {
    left: var(--s2);
  }
  .tick {
    right: var(--s2);
    background: #fff;
    color: #111;
  }
  .add {
    color: var(--muted);
    background: transparent;
    border: 1.5px dashed var(--border);
    flex-direction: row;
    align-items: center;
    justify-content: center;
    gap: var(--s2);
    font-weight: 600;
  }
  .add::after {
    display: none;
  }
  .del {
    position: absolute;
    top: -6px;
    right: -6px;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--danger);
    color: #fff;
  }
  .mine {
    margin-top: var(--s2);
  }
  dialog {
    border: 1px solid var(--border);
    border-radius: var(--r-l);
    background: var(--surface);
    color: var(--text);
    padding: var(--s5);
    width: min(92vw, 380px);
  }
  dialog::backdrop {
    background: rgba(0, 0, 0, 0.55);
  }
  form {
    display: grid;
    gap: var(--s4);
  }
  .field {
    display: grid;
    gap: var(--s2);
    font-size: 0.9rem;
    color: var(--muted);
  }
  .field input {
    min-height: 48px;
    border-radius: var(--r-m);
    border: 1px solid var(--border);
    background: var(--surface-2);
    padding: 0 var(--s3);
    font-size: 1rem;
    color: var(--text);
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--s2);
  }
  .primary {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-ink);
  }
  .primary:disabled {
    opacity: 0.5;
  }
</style>
