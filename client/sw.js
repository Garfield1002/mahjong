/**
 * The app, kept on the device: it opens without a connection. vite.config.ts
 * fills in the two constants and writes this beside index.html.
 *
 * Online, the page itself always comes from the network, so a deploy is picked
 * up on the next load and friends play the same version. A new worker waits
 * until every open page of the old version is closed before it clears that
 * version's files: it never takes them from under a game.
 */
const BUILD = '__BUILD__';
const FILES = ['__FILES__'];

const PREFIX = 'riichi-';
const CACHE = PREFIX + BUILD;
const at = (f) => new URL(f, self.registration.scope).href;
const PAGE = at('index.html');
const known = new Set(FILES.map(at));
/** a slow network gets the kept page */
const PATIENCE_MS = 4000;

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(FILES.map((f) => new Request(at(f), { cache: 'reload' })));
      // mid-deploy the page may still be the last version's: don't keep a mix, the next visit tries again
      const page = await (await cache.match(PAGE)).text();
      const entry = page.match(/assets\/index-[\w-]+\.js/)?.[0];
      if (!entry || !known.has(at(entry))) {
        await caches.delete(CACHE);
        throw new Error('the page is from another build');
      }
    })(),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

async function page(req) {
  const kept = () => caches.match(PAGE, { cacheName: CACHE, ignoreVary: true });
  const net = fetch(req).then((r) => (r.ok || r.type === 'opaqueredirect' ? r : Promise.reject(new Error(String(r.status)))));
  const slow = new Promise((ok) => setTimeout(ok, PATIENCE_MS)).then(kept);
  try {
    return (await Promise.race([net, slow])) ?? (await net);
  } catch (err) {
    const k = await kept();
    if (k) return k;
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const { request: req } = e;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  url.search = url.hash = '';
  if (req.mode === 'navigate') {
    if (url.href === self.registration.scope || url.href === PAGE) e.respondWith(page(req));
    return;
  }
  if (known.has(url.href)) e.respondWith(caches.match(url.href, { cacheName: CACHE, ignoreVary: true }).then((r) => r ?? fetch(req)));
});
