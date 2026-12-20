<script lang="ts">
  import Icon from './Icon.svelte';
  import SaveDialog from './SaveDialog.svelte';
  import SceneEditor from './SceneEditor.svelte';
  import type { Device } from '../lib/device.svelte';
  import { SCENE_GROUPS, freePresetId } from '../lib/catalog';
  import { effectItems, gradient, presetItems, sceneItems, type LookItem } from '../lib/looks';
  import { lang, t } from '../lib/i18n';

  let { device }: { device: Device } = $props();

  type Seg = 'scenes' | 'fx' | 'mine';
  let seg = $state<Seg>('scenes');
  let managing = $state(false);
  let saver: ReturnType<typeof SaveDialog> | undefined = $state();
  let editor: ReturnType<typeof SceneEditor> | undefined = $state();

  // ready scenes the owner hid on this phone/browser (they can be shown again)
  const HIDDEN_KEY = 'perkuno.hidden';
  const readHidden = (): string[] => {
    try {
      const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]');
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  };
  let hidden = $state<string[]>(readHidden());
  function setHidden(next: string[]) {
    hidden = next;
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
    } catch {
      /* private mode: only for this visit */
    }
  }
  const allScenes = $derived(sceneItems(device.effects, device.hasSound, lang));
  const scenes = $derived(allScenes.filter((i) => !hidden.includes(i.key)));
  const nHidden = $derived(allScenes.filter((i) => hidden.includes(i.key)).length);
  // the library is folded by groups; today's holiday/season stays open on top
  const today = $derived(scenes.filter((i) => i.today));
  const groups = $derived(
    SCENE_GROUPS.map((g) => ({ ...g, items: scenes.filter((i) => i.group === g.id && !i.today) })).filter((g) => g.items.length),
  );
  const OPEN_KEY = 'perkuno.groups';
  let open = $state<string[]>(
    (() => {
      try {
        const v = JSON.parse(localStorage.getItem(OPEN_KEY) ?? 'null');
        return Array.isArray(v) ? v : ['cozy'];
      } catch {
        return ['cozy'];
      }
    })(),
  );
  function toggleGroup(id: string) {
    open = open.includes(id) ? open.filter((x) => x !== id) : [...open, id];
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(open));
    } catch {
      /* private mode */
    }
  }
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
  {#if (seg === 'mine' && mine.length) || seg === 'scenes'}
    <button class="chip edit" class:primary={managing} data-act="manage" aria-pressed={managing} onclick={() => (managing = !managing)}>{managing ? t('done') : t('manage')}</button>
  {/if}
</div>

<div class="list">
  {#snippet row(i: LookItem)}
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
      {#if managing && i.presetId}
        <button class="icon-btn del" aria-label={`${t('delete')}: ${i.name}`} onclick={() => remove(i)}><Icon name="trash" size={20} /></button>
      {:else if managing}
        <button class="icon-btn" data-act="hide" aria-label={`${t('hideScene')}: ${i.name}`} onclick={() => setHidden([...hidden, i.key])}><Icon name="eyeoff" size={20} /></button>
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
  {/snippet}
  {#if seg === 'scenes'}
    {#if today.length}
      <p class="gh today" data-group="today">{t('grpToday')}</p>
      {#each today as i (i.key)}{@render row(i)}{/each}
    {/if}
    {#each groups as g (g.id)}
      {@const isOpen = open.includes(g.id) || managing}
      <button class="group" data-group={g.id} aria-expanded={isOpen} onclick={() => toggleGroup(g.id)}>
        <span class="ic"><Icon name={g.icon} size={20} /></span>
        <span class="gname">{t(('grp_' + g.id) as never)}</span>
        <span class="gdots">{#each g.items.slice(0, 4) as i (i.key)}<span class="dot" style="background:{gradient(i.stops)}"></span>{/each}</span>
        <span class="gn">{g.items.length}</span>
        <span class="chev" class:up={isOpen}><Icon name="chevron" size={18} /></span>
      </button>
      {#if isOpen}
        <div class="gitems">{#each g.items as i (i.key)}{@render row(i)}{/each}</div>
      {/if}
    {/each}
  {:else}
    {#each list as i (i.key)}{@render row(i)}{/each}
  {/if}
  {#if seg === 'mine' && !mine.length}<p class="hint">{t('noMine')}</p>{/if}
  {#if seg === 'scenes' && nHidden}
    <button class="link-btn shown" data-act="show-hidden" onclick={() => setHidden([])}>{t('showHidden', { n: nHidden })}</button>
  {/if}
  {#if managing}<p class="hint">{seg === 'mine' ? t('manageMineHint') : t('manageScenesHint')}</p>{/if}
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
    margin: 0 0 var(--s2) auto;
    min-height: 36px;
  }
  .gh {
    margin: var(--s4) 0 var(--s1);
    font-size: 0.82rem;
    font-weight: 650;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .group {
    display: flex;
    align-items: center;
    gap: var(--s3);
    min-height: 56px;
    padding: var(--s2) 0;
    border-bottom: 1px solid var(--line);
    text-align: left;
    width: 100%;
  }
  .group .ic {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 12px;
    background: var(--soft, #f4f4f5);
  }
  .gname {
    flex: 1;
    font-weight: 650;
  }
  .gdots {
    display: flex;
  }
  .gdots .dot {
    width: 14px;
    height: 14px;
    margin-left: -4px;
    border: 2px solid var(--bg, #fff);
    border-radius: 50%;
  }
  .gn {
    color: var(--muted);
    font-size: 0.9rem;
    min-width: 1.5em;
    text-align: right;
  }
  .chev {
    color: var(--muted);
    transition: transform 0.2s;
  }
  .chev.up {
    transform: rotate(180deg);
  }
  .gitems {
    padding-left: var(--s3);
    border-left: 2px solid var(--line);
    margin: 0 0 var(--s2) var(--s4);
  }
  .shown {
    justify-self: start;
    margin-top: var(--s3);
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
