<script lang="ts">
  import Icon from './Icon.svelte';
  import StarButton from './StarButton.svelte';
  import Tile from './Tile.svelte';
  import type { Device } from '../lib/device.svelte';
  import { SCENE_GROUPS, freePresetId } from '../lib/catalog';
  import { presetItems, sceneItems, type LookItem } from '../lib/looks';
  import { lang, t, type Key } from '../lib/i18n';
  import { reveal } from '../lib/reveal';

  let { device, lookName, ontune, oncreate }: { device: Device; lookName: string; ontune: () => void; oncreate: () => void } = $props();

  let managing = $state(false);

  const read = <T,>(key: string, or: T): T => {
    try {
      return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? or;
    } catch {
      return or;
    }
  };
  const write = (key: string, v: unknown) => {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      /* private mode: only for this visit */
    }
  };

  // ready scenes the owner hid on this phone/browser (they can be shown again)
  const HIDDEN_KEY = 'perkuno.hidden';
  const was = read<unknown>(HIDDEN_KEY, []);
  let hidden = $state<string[]>(Array.isArray(was) ? was.filter((x) => typeof x === 'string') : []);
  function setHidden(next: string[]) {
    hidden = next;
    write(HIDDEN_KEY, next);
  }

  const all = $derived(sceneItems(device.effects, device.hasSound, lang));
  const scenes = $derived(all.filter((i) => !hidden.includes(i.key)));
  const nHidden = $derived(all.length - scenes.length);
  const mine = $derived(presetItems(device.presets));
  const canSave = $derived(freePresetId(device.presets) > 0);

  // one group at a time; today's holiday or season comes first, then the owner's own scenes
  const groups = $derived([
    ...(scenes.some((i) => i.today) ? [{ id: 'today', name: t('grpToday') }] : []),
    { id: 'mine', name: t('mine') },
    ...SCENE_GROUPS.filter((g) => scenes.some((i) => i.group === g)).map((g) => ({ id: g as string, name: t(('grp_' + g) as Key) })),
  ]);
  const GROUP_KEY = 'perkuno.group';
  let chosen = $state(read<string>(GROUP_KEY, 'cozy'));
  const group = $derived((groups.find((g) => g.id === chosen) ?? groups.find((g) => g.id === 'cozy') ?? groups[0]).id);
  const inGroup = (i: LookItem) => (group === 'today' ? i.today : i.group === group);
  const items = $derived(group === 'mine' ? mine : scenes.filter(inGroup));
  const offerHidden = $derived(nHidden > 0 && group !== 'mine' && (managing || all.some((i) => hidden.includes(i.key) && inGroup(i))));

  function choose(id: string) {
    chosen = id;
    managing = false;
    write(GROUP_KEY, id);
  }

  function remove(i: LookItem) {
    if (i.presetId && confirm(t('deleteAsk', { n: i.name }))) void device.deletePreset(i.presetId);
  }
</script>

<div class="strip" role="tablist" aria-label={t('scenes')} use:reveal>
  {#each groups as g (g.id)}
    <button class="chip" role="tab" data-group={g.id} aria-selected={group === g.id} onclick={() => choose(g.id)}>{g.name}</button>
  {/each}
</div>

<section class="section" data-shown={group}>
  <div class="section-head">
    <h2>{groups.find((g) => g.id === group)?.name}</h2>
    {#if items.length || managing}
      <button class="link-btn" data-act="manage" aria-pressed={managing} onclick={() => (managing = !managing)}>{managing ? t('done') : t('manage')}</button>
    {/if}
    {#if canSave && !managing}<button class="link-btn" data-act="new-scene" onclick={oncreate}>+ {t('seNew')}</button>{/if}
  </div>
  {#if managing}<p class="note">{group === 'mine' ? t('manageMineHint') : t('manageScenesHint')}</p>{/if}
  <div class="tiles">
    {#each items as i (i.key)}
      <div class="cell">
        <Tile item={i} active={device.look === i.key} fav={!managing && device.isFav(i.key)} onclick={() => device.applyKey(i.key)} />
        {#if managing && i.presetId}
          <button class="icon-btn corner del" aria-label={`${t('delete')}: ${i.name}`} onclick={() => remove(i)}><Icon name="trash" size={20} /></button>
        {:else if managing}
          <button class="icon-btn corner" data-act="hide" aria-label={`${t('hideScene')}: ${i.name}`} onclick={() => setHidden([...hidden, i.key])}><Icon name="eyeoff" size={20} /></button>
        {/if}
      </div>
    {/each}
  </div>
  {#if group === 'mine' && !mine.length}<p class="note">{t('noMine')}</p>{/if}
  {#if offerHidden}
    <button class="link-btn shown" data-act="show-hidden" onclick={() => setHidden([])}>{t('showHidden', { n: nHidden })}</button>
  {/if}
</section>

<!-- What shines now: the star and the tuning belong to it, so the tiles stay simple. -->
<div class="bar" data-now={device.look}>
  <span class="nm">{lookName}<small>{device.state?.on ? t('nowOn') : t('stateOff')}</small></span>
  <StarButton {device} name={lookName} />
  <button class="chip" data-act="tune" aria-haspopup="dialog" onclick={ontune}><Icon name="sliders" size={18} />{t('tune')}</button>
</div>

<style>
  .section-head {
    gap: var(--s4);
  }
  h2 {
    margin-right: auto;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 10px;
  }
  .cell {
    position: relative;
    display: grid;
    min-width: 0;
  }
  .corner {
    position: absolute;
    top: 0;
    right: 0;
  }
  .del {
    color: var(--danger);
  }
  .shown {
    justify-self: start;
    margin: 0;
  }
  .bar {
    position: fixed;
    z-index: 1;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(var(--tabs-h) + 10px);
    width: min(492px, calc(100vw - 28px));
    min-height: 62px;
    padding: 0 9px 0 18px;
    display: flex;
    align-items: center;
    gap: var(--s1);
    border-radius: 20px;
    background: var(--ink);
    color: var(--ink-on);
  }
  .nm {
    flex: 1;
    min-width: 0;
    font-weight: 650;
    line-height: 1.2;
    overflow-wrap: anywhere;
  }
  .nm small {
    display: block;
    font-weight: 400;
    font-size: 0.8rem;
    opacity: 0.75;
  }
  .bar .chip {
    border: 0;
    color: var(--text);
    background: var(--bg);
  }
  .bar :global(.star),
  .bar :global(.star[aria-pressed='true']) {
    color: inherit;
  }
</style>
