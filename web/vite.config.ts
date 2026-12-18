import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

// One self-contained HTML file: it is uploaded to the WLED filesystem as /index.htm.gz.
export default defineConfig({
  plugins: [
    svelte(),
    viteSingleFile(),
    { name: 'app-version', transformIndexHtml: (html: string) => html.replace('%APP_VERSION%', pkg.version) },
  ],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: { target: 'es2020', outDir: 'dist', assetsInlineLimit: 100_000_000, cssCodeSplit: false, reportCompressedSize: false },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
