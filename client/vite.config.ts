import { defineConfig, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const engineSrc = fileURLToPath(new URL('../engine/src/index.ts', import.meta.url));
const sharedSrc = fileURLToPath(new URL('../shared/src/index.ts', import.meta.url));

// Resolve NodeNext-style `./foo.js` specifiers to the sibling `./foo.ts` source.
const tsJsResolve = (): Plugin => ({
  name: 'ts-js-resolve',
  enforce: 'pre',
  resolveId(source, importer) {
    if (importer && source.endsWith('.js') && (source.startsWith('./') || source.startsWith('../'))) {
      const candidate = resolve(dirname(importer), source.replace(/\.js$/, '.ts'));
      if (existsSync(candidate)) return candidate;
    }
    return null;
  },
});

export default defineConfig({
  plugins: [tsJsResolve(), svelte()],
  resolve: {
    alias: {
      '@mahjong/engine': engineSrc,
      '@mahjong/shared': sharedSrc,
    },
  },
  server: {
    proxy: {
      '/ws': { target: 'ws://localhost:8787', ws: true },
      '/health': { target: 'http://localhost:8787' },
    },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
  },
});
