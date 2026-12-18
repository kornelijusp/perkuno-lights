<script lang="ts">
  import Icon from './Icon.svelte';

  let {
    icon,
    label,
    value,
    min = 0,
    max = 255,
    text,
    name,
    warm = false,
    oninput,
  }: {
    icon: string;
    label: string;
    value: number;
    min?: number;
    max?: number;
    text: string;
    name: string;
    warm?: boolean;
    oninput: (v: number, final: boolean) => void;
  } = $props();

  const p = $derived(((value - min) / (max - min)) * 100);
</script>

<label class="sl">
  <span class="r"><Icon name={icon} size={18} /><span class="n">{label}</span><span class="v" aria-hidden="true">{text}</span></span>
  <input
    class="line-range"
    class:warm
    type="range"
    data-key={name}
    {min}
    {max}
    {value}
    style="--p:{p}%"
    aria-valuetext={text}
    oninput={(e) => oninput(+e.currentTarget.value, false)}
    onchange={(e) => oninput(+e.currentTarget.value, true)}
  />
</label>

<style>
  .sl {
    display: grid;
    gap: 2px;
  }
  .r {
    display: flex;
    align-items: center;
    gap: var(--s2);
    font-size: 0.95rem;
  }
  .v {
    margin-left: auto;
    color: var(--muted);
    font-size: 0.9rem;
  }
</style>
