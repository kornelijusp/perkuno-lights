<script lang="ts">
  // "Control together" where the light is controlled: the switch at once, the name opens the list of decorations.
  import Icon from './Icon.svelte';
  import type { Device } from '../lib/device.svelte';
  import { t } from '../lib/i18n';

  let { device, onopen }: { device: Device; onopen: () => void } = $props();

  let busy = $state(false);
  const names = $derived(device.peers.filter((p) => p.ok && (!device.syncOn || p.linked)).map((p) => p.name));
  const own = $derived(device.info?.perkuno?.lock?.on ? (device.info.perkuno.lock.peers ?? 0) : 0); // locked: only the owner's own ones, known by number

  async function toggle() {
    busy = true;
    await device.setTogether(!device.syncOn);
    busy = false;
  }
</script>

<div class="grp">
  <div class="rw">
    <button class="nm" data-act="sync" aria-haspopup="dialog" onclick={onopen}>
      <span>{t('togetherShort')}<Icon name="right" size={15} /></span>
      <small>{names.length ? names.join(', ') : own ? t('togetherOwn', { n: own }) : t('separate')}</small>
    </button>
    <button class="switch" role="switch" data-sw="together-home" aria-checked={device.syncOn} aria-label={t('togetherShort')} disabled={busy} onclick={toggle}></button>
  </div>
</div>

<style>
  .nm {
    text-align: left;
  }
  .nm span {
    display: flex;
    align-items: center;
    gap: 3px;
  }
</style>
