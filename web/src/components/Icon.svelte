<script lang="ts">
  // Small hand-drawn stroke icons (24×24), kept inline so the device page needs no network.
  const PATHS: Record<string, string> = {
    power: 'M12 3v8M6.4 7.2a8 8 0 1 0 11.2 0',
    sun: 'M12 8.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
    chevron: 'M6 9l6 6 6-6',
    check: 'M5 12.5l4.5 4.5L19 7.5',
    plus: 'M12 5v14M5 12h14',
    music: 'M9 18V6l10-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM19 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
    timer: 'M12 21a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 8v4.5l3 2M9.5 2.5h5',
    close: 'M6 6l12 12M18 6L6 18',
    trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
    offline: 'M3 3l18 18M8.5 16a5 5 0 0 1 7 0M5 12.5a10 10 0 0 1 4-2.4M15.5 10.2a10 10 0 0 1 3.5 2.3M12 19.5h.01',
    sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
    sparkle: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
    drop: 'M12 3s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11z',
    list: 'M4 6h16M4 12h16M4 18h10',
    refresh: 'M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5',
    home: 'M4 11l8-7 8 7M6 10v10h12V10M10 20v-6h4v6',
    grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    back: 'M15 5l-7 7 7 7',
    star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z',
    bookmark: 'M7 4h10v16l-5-4-5 4z',
    eyeoff: 'M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 8.5 4.5 9.5 6-.5.8-1.6 2.2-3.1 3.5M6.4 7.6C4.5 9 3.1 10.9 2.5 12c1 1.5 4.5 6 9.5 6 1.6 0 3-.4 4.3-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2',
    pencil: 'M4 20l4-1L19 8a2.1 2.1 0 0 0-3-3L5 16zM14 7l3 3',
    heart: 'M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.2 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z',
    flag: 'M5 21V4M5 4h13l-2.5 4L18 12H5',
    egg: 'M12 3c3.6 0 6.5 6 6.5 10a6.5 6.5 0 0 1-13 0C5.5 9 8.4 3 12 3z',
    flower: 'M7 5l2.5 2.5L12 4l2.5 3.5L17 5v4a5 5 0 0 1-10 0zM12 14v7M12 18c-2-2-4-2-5-1M12 17c2-2 4-2 5-1',
    leaf: 'M5 19C5 10 10 5 20 4c-.5 9-5 15-14 15zM5 19l8-8',
    people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c.8-3.6 3.2-5.5 6-5.5s5.2 1.9 6 5.5M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.8c1.6.7 2.6 2.4 3 5.2',
    lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 15v2',
    link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    candle: 'M9 21V11h6v10M7 21h10M12 11V9M12 3s2.2 2 2.2 3.8a2.2 2.2 0 0 1-4.4 0C9.8 5 12 3 12 3z',
    flame: 'M12 3c3 3 5.5 6 5.5 10a5.5 5.5 0 0 1-11 0c0-2 1-3.6 2.2-4.8.2 1.6 1 2.6 2 2.8C10 8 10.6 5.4 12 3z',
    tree: 'M12 3l4 5h-2l4 5h-3l3 4H6l3-4H6l4-5H8zM12 17v4',
    snow: 'M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M12 7l-2-2M12 7l2-2M12 17l-2 2M12 17l2 2',
    wave: 'M3 9c2.2-2 4.4-2 6 0s3.8 2 6 0 3.8-2 6 0M3 15c2.2-2 4.4-2 6 0s3.8 2 6 0 3.8-2 6 0',
    aurora: 'M4 19c1-7 3-11 5-14M10 19c.5-6 2-10 4-13M16 19c.3-5 1.3-8 3-11',
    moon: 'M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z',
    pulse: 'M3 12h4l2.5-6 4 12 2.5-6h5',
    rainbow: 'M3 18a9 9 0 0 1 18 0M7 18a5 5 0 0 1 10 0',
    meteor: 'M20 4L10 14M20 4l-6 1M20 4l-1 6M7 13a4 4 0 1 0 4 4',
    bolt: 'M13 3L5 13.5h6L10 21l8-10.5h-6z',
    gauge: 'M4.5 17a8.5 8.5 0 1 1 15 0M12 13l4-5',
    swap: 'M4 8h14l-3-3M20 16H6l3 3',
    blend: 'M14 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0zM20 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0z',
    thermo: 'M10 4a2 2 0 1 1 4 0v9.5a4 4 0 1 1-4 0z',
    undo: 'M4 9h10a5 5 0 0 1 0 10H9M4 9l4-4M4 9l4 4',
  };
  let { name, size = 22, fill = false }: { name: keyof typeof PATHS | string; size?: number; fill?: boolean } = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill={fill ? 'currentColor' : 'none'}
  stroke="currentColor"
  stroke-width="1.5"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
  focusable="false"><path d={PATHS[name] ?? PATHS.sparkle} /></svg>
