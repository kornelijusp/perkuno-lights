<script lang="ts">
  // The decoration on the screen: as many lights as the strip has, moving the way the running effect does.
  // Touching a light makes it flare; switching on lights them one after another.
  import { frame, kindOf, mix, parseHex } from '../lib/preview';

  let { on, bri, stops, fx, speed, count }: { on: boolean; bri: number; stops: string[]; fx: string | undefined; speed: number; count: number } = $props();

  let canvas: HTMLCanvasElement | undefined = $state();
  const n = $derived(Math.min(16, Math.max(3, count || 10)));
  const kind = $derived(kindOf(fx));
  const colors = $derived(stops.map(parseHex));

  // Kept outside reactivity: they change every frame.
  let power = 0; // 0 = dark … n = every light lit (lights come on one after another)
  let flare: number[] = [];
  let last = 0;

  function touch(e: PointerEvent) {
    if (!canvas || !(e.buttons || e.type === 'pointerdown')) return;
    const r = canvas.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left) / r.width) * n - 0.5);
    for (let k = -1; k <= 1; k++) if (i + k >= 0 && i + k < n) flare[i + k] = Math.max(flare[i + k] ?? 0, k ? 0.45 : 1);
  }

  $effect(() => {
    const c = canvas;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    // Read here so the loop restarts when any of them changes.
    const [N, K, C, ON, BRI, SP] = [n, kind, colors, on, bri, speed] as const;
    let raf = 0;
    const draw = (ms: number) => {
      // half of the screen's frames: the glow looks the same, the phone stays cooler
      if (last && ms - last < 30) return void (raf = requestAnimationFrame(draw));
      const dt = last ? Math.min(0.1, (ms - last) / 1000) : 0;
      last = ms;
      power = ON ? Math.min(N, power + dt * N * 2.2) : Math.max(0, power - dt * N * 3);
      const dpr = Math.min(3, devicePixelRatio || 1);
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const step = w / N;
      const core = Math.min(11, step * 0.24);
      const strength = 0.35 + 0.65 * (BRI / 255);
      for (let i = 0; i < N; i++) {
        const x = step * (i + 0.5);
        const y = h / 2;
        const lit = Math.min(1, Math.max(0, power - i));
        const f = frame(K, still ? 0 : ms / 1000, i, N, SP);
        const fl = flare[i] ?? 0;
        if (fl > 0.01) flare[i] = fl * (1 - Math.min(1, dt * 3.5));
        const level = Math.min(1, f.level * strength + fl * 0.6) * lit;
        // the unlit bulb
        ctx.fillStyle = dark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.09)';
        ctx.beginPath();
        ctx.arc(x, y, core * 0.62, 0, 6.2832);
        ctx.fill();
        if (level <= 0.01) continue;
        const [r, g, b] = mix(C, f.p).map(Math.round);
        const halo = core * (2.1 + 1.5 * level + fl);
        const grad = ctx.createRadialGradient(x, y, 0, x, y, halo);
        grad.addColorStop(0, `rgba(${r},${g},${b},${0.55 * level})`);
        grad.addColorStop(0.45, `rgba(${r},${g},${b},${0.22 * level})`);
        grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, halo, 0, 6.2832);
        ctx.fill();
        ctx.fillStyle = `rgba(${r},${g},${b},${0.35 + 0.65 * level})`;
        ctx.beginPath();
        ctx.arc(x, y, core * (0.62 + 0.3 * level + 0.25 * fl), 0, 6.2832);
        ctx.fill();
      }
      // a steady colour does not move: nothing to draw until it changes or a light is touched
      const moving = !still && ((ON && K !== 'steady') || flare.some((v) => v > 0.01));
      if (moving || power !== (ON ? N : 0)) raf = requestAnimationFrame(draw);
      else last = 0;
    };
    raf = requestAnimationFrame(draw);
    const wake = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(draw);
    };
    c.addEventListener('pointerdown', wake);
    c.addEventListener('pointermove', wake);
    return () => {
      cancelAnimationFrame(raf);
      c.removeEventListener('pointerdown', wake);
      c.removeEventListener('pointermove', wake);
      last = 0;
    };
  });
</script>

<canvas bind:this={canvas} class="lights" data-kind={kind} data-n={n} aria-hidden="true" onpointerdown={touch} onpointermove={touch}></canvas>

<style>
  .lights {
    display: block;
    width: 100%;
    height: 76px;
    touch-action: pan-y;
  }
</style>
