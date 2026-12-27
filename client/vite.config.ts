import { defineConfig, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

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

// The service worker, told every file of this build (link previews and the version apart).
const serviceWorker = (): Plugin => {
  let out = '';
  return {
    name: 'service-worker',
    apply: 'build',
    configResolved: (c) => void (out = resolve(c.root, c.build.outDir)),
    closeBundle() {
      if (!existsSync(join(out, 'index.html'))) return; // the build failed
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile())
        .map((f) => relative(out, join(f.parentPath, f.name)).split(sep).join('/'))
        .filter((f) => !['sw.js', 'version.txt', 'og.png', 'tiles/README.txt'].includes(f))
        .sort();
      const src = readFileSync(fileURLToPath(new URL('./sw.js', import.meta.url)), 'utf8');
      writeFileSync(join(out, 'sw.js'), src.replace("'__BUILD__'", JSON.stringify(BUILD)).replace("['__FILES__']", JSON.stringify(files)));
    },
  };
};

export default defineConfig({
  define: { __BUILD__: JSON.stringify(BUILD) },
  plugins: [tsJsResolve(), svelte(), versionFile(), serviceWorker()],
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
