import { mergeConfig } from 'vite';
import base from './vite.config';

// The phone app: the same page with Shell.svelte in front of it (decoration list, home/away routing).
// Kept out of the firmware build, which has a size budget.
export default mergeConfig(base, {
  plugins: [
    {
      name: 'app-entry',
      transformIndexHtml: { order: 'pre' as const, handler: (html: string) => html.replace('/src/main.ts', '/src/app-main.ts') },
    },
  ],
  build: { outDir: 'dist-app' },
});
