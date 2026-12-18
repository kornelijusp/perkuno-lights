<script lang="ts">
  import type { Device } from '../lib/device.svelte';
  import { t } from '../lib/i18n';

  // `fav`: also star the saved scene, so it shows up on the home screen.
  let { device }: { device: Device } = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  let name = $state('');
  let saving = $state(false);
  let fav = $state(false);

  export function open(asFavourite = false) {
    name = '';
    fav = asFavourite;
    dialog?.showModal();
  }

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    saving = true;
    const id = await device.savePreset(name);
    if (id > 0 && fav && !device.isFav(`p:${id}`)) device.toggleFav(`p:${id}`);
    saving = false;
    dialog?.close();
  }
</script>

<dialog bind:this={dialog} aria-labelledby="save-h">
  <form onsubmit={save}>
    <h3 id="save-h">{fav ? t('saveFav') : t('saveCurrent')}</h3>
    <label class="field">
      <span>{t('sceneName')}</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input bind:value={name} maxlength="32" autofocus required />
    </label>
    <div class="actions">
      <button type="button" class="chip" onclick={() => dialog?.close()}>{t('cancel')}</button>
      <button type="submit" class="chip primary" disabled={saving || !name.trim()}>{t('save')}</button>
    </div>
  </form>
</dialog>

<style>
  form {
    display: grid;
    gap: var(--s5);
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
    padding: 0;
    font-size: 1.1rem;
    color: var(--text);
    border-radius: 0;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--s2);
  }
</style>
