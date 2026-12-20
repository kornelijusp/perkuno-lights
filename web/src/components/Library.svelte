<script lang="ts">
  import Icon from './Icon.svelte';
  import SaveDialog from './SaveDialog.svelte';
  import SceneEditor from './SceneEditor.svelte';
  import type { Device } from '../lib/device.svelte';
  import { freePresetId } from '../lib/catalog';
  import { effectItems, gradient, presetItems, sceneItems, type LookItem } from '../lib/looks';
  import { lang, t } from '../lib/i18n';

  let { device }: { device: Device } = $props();

  type Seg = 'scenes' | 'fx' | 'mine';
  let seg = $state<Seg>('scenes');
  let managing = $state(false);
  let saver: ReturnType<typeof SaveDialog> | undefined = $state();
  let editor: ReturnType<typeof SceneEditor> | undefined = $state();

  const scenes = $derived(sceneItems(device.effects, device.hasSound, lang));
  const effects = $derived(effectItems(device.effects, device.hasSound, lang));
  const mine = $derived(presetItems(device.presets));
  const list = $derived(seg === 'scenes' ? scenes : seg === 'fx' ? effects : mine);
  const canSave = $derived(freePresetId(device.presets) > 0);
  const SEGS: { id: Seg; label: string }[] = [
    { id: 'scenes', label: t('scenes') },
    { id: 'fx', label: t('effects') },
    { id: 'mine', label: t('mine') },
  ];

  /** Own scene: change it. Ready scene or effect: show it, then make your own copy of it. */
  function change(i: LookItem) {
    if (i.presetId) return void editor?.edit(i.presetId);
    device.applyKey(i.key);
    setTimeout(() => editor?.create(seg === 'scenes' ? t('seCopyName', { n: i.name }) : ''), 300);
  }

  function remove(i: LookItem) {
    if (i.presetId && confirm(t('deleteAsk', { n: i.name }))) void device.deletePreset(i.presetId);
  }
</script>

<div class="segs" role="tablist">
  {#each SEGS as s (s.id)}
    <button role="tab" data-seg={s.id} aria-selected={seg === s.id} onclick={() => ((seg = s.id), (managing = false))}>{s.label}</button>
  {/each}
  {#if seg === 'mine' && mine.length}
    <button class="link-btn edit" onclick={() => (managing = !managing)}>{managing ? t('done') : t('manage')}</button>
  {/if}
</div>

<div class="list">
  {#each list as i (i.key)}
    <div class="item-wrap">
      <button class="item" aria-pressed={device.look === i.key} onclick={() => device.applyKey(i.key)}>
        <span class="ic"><Icon name={i.icon} size={20} /></span>
        <span class="nm">
          {i.name}
          {#if i.note}<small>{i.note === 'music' ? t('music') : t('playlist')}</small>{/if}
        </span>
        {#if i.stops.length}<span class="dot" style="background:{gradient(i.stops)}"></span>{/if}
      </button>
      {#if !managing && (i.presetId || canSave)}
        <button class="icon-btn" data-act="change" aria-label={`${i.presetId ? t('seEdit') : t('seMakeOwn')}: ${i.name}`} onclick={() => change(i)}><Icon name="pencil" size={20} /></button>
      {/if}
      {#if managing}
        <button class="icon-btn del" aria-label={`${t('delete')}: ${i.name}`} onclick={() => remove(i)}><Icon name="trash" size={20} /></button>
      {:else}
        <button
          class="icon-btn"
          aria-pressed={device.isFav(i.key)}
          aria-label={`${device.isFav(i.key) ? t('favRemove') : t('favAdd')}: ${i.name}`}
          onclick={() => device.toggleFav(i.key)}
        >
          <Icon name="star" size={20} fill={device.isFav(i.key)} />
        </button>
      {/if}
    </div>
  {/each}
  {#if seg === 'mine' && !mine.length}<p class="hint">{t('noMine')}</p>{/if}
</div>

{#if canSave && !managing}
  <button class="chip add primary" data-act="new-scene" onclick={() => editor?.create()}><Icon name="plus" size={18} />{t('seNew')}</button>
{/if}

<SaveDialog bind:this={saver} {device} />
<SceneEditor bind:this={editor} {device} />

<style>
  .segs {
    display: flex;
    align-items: flex-end;
    gap: var(--s5);
    border-bottom: 1px solid var(--line);
  }
  .segs [role='tab'] {
    min-height: 44px;
    padding: 0 0 var(--s3);
    color: var(--muted);
    font-size: 1rem;
    display: flex;
    align-items: flex-end;
  }
  .segs [aria-selected='true'] {
    color: var(--text);
    font-weight: 650;
    box-shadow: 0 1.5px 0 var(--ink);
  }
  .edit {
    margin: 0 0 0 auto;
  }
  .list {
    display: grid;
  }
  .del {
    color: var(--danger);
  }
  .hint {
    color: var(--muted);
    font-size: 0.92rem;
    margin: var(--s4) 0 0;
  }
  .add {
    justify-self: start;
  }
</style>
