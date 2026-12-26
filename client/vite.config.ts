import { defineConfig, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const engineSrc = fileURLToPath(new URL('../engine/src/index.ts', import.meta.url));
const serverSrc = fileURLToPath(new URL('../server/src', import.meta.url));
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

// A build id baked into the bundle and written to dist/version.txt. The server
// sends the id it's serving in `joined`; a client from an older deploy reloads.
const BUILD = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const versionFile = (): Plugin => ({
  name: 'version-file',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.txt', source: BUILD });
  },
});

export default defineConfig({
  define: { __BUILD__: JSON.stringify(BUILD) },
  plugins: [tsJsResolve(), svelte(), versionFile()],
  resolve: {
    alias: {
      '@mahjong/engine': engineSrc,
      '@mahjong/shared': sharedSrc,
      // hosting a table in the browser runs the server's own game code
      '@mahjong/server': serverSrc,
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
