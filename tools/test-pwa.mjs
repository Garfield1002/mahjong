// The installed app: a manifest and icons that hold up, everything on the
// device working with the site gone, a deploy picked up on the next load, and
// the way back to a game left without its link. Run: npm run test:pwa
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { extname } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const DIST = `${ROOT}client/dist-pwa-test/`;
const checks = [];
const ok = (n, c, x = '') => { checks.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  — ' + x : ''}`); };
const env = { ...process.env, VITE_P2P: '1', VITE_BROKER: '127.0.0.1:9' }; // no broker: nothing here touches the public one
execFileSync('npm', ['-w', '@mahjong/client', 'run', 'build', '--', '--base', './', '--outDir', 'dist-pwa-test'], { cwd: ROOT, env, stdio: ['ignore', 'ignore', 'ignore'] });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
let up = true;
/** what a later deploy would serve instead */
let deploy = (f, body) => body;
const site = createServer(async (q, r) => {
  if (!up) return q.socket.destroy();
  const path = new URL(q.url, 'http://x').pathname;
  try {
    if (!path.startsWith('/mahjong/') || path.includes('..')) throw 0;
    const f = path.slice(9) || 'index.html';
    const body = await readFile(DIST + f);
    r.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(deploy(f, body));
  } catch {
    r.writeHead(404).end();
  }
});
await new Promise((r) => site.listen(0, r));
const url = `http://localhost:${site.address().port}/mahjong/`;
const browser = await chromium.launch({ executablePath: '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell' });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const errors = [];
const page = async () => { const p = await ctx.newPage(); p.setDefaultTimeout(10_000); p.on('pageerror', (e) => errors.push(e.message)); return p; };
const seen = (l) => l.first().waitFor().then(() => true, () => false);

// ---- installable ----
const m = JSON.parse(await readFile(`${DIST}manifest.webmanifest`, 'utf8'));
const size = async (f) => { const b = await readFile(DIST + f); return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`; };
ok('the icons are the sizes they say', (await Promise.all(m.icons.map(async (i) => (await size(i.src)) === i.sizes))).every(Boolean) && m.icons.some((i) => i.purpose === 'maskable'));
let p = await page();
await p.goto(url);
ok('the manifest is found from the page', (await p.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json())).display === 'standalone');
await p.evaluate(() => navigator.serviceWorker.ready);
await p.waitForFunction(() => navigator.serviceWorker.controller);
const kept = () => p.evaluate(async () => Promise.all((await caches.keys()).map(async (k) => [k, (await (await caches.open(k)).keys()).length])));
ok('the app is kept on the device', (await kept()).length === 1, JSON.stringify(await kept()));

// ---- the site is gone ----
up = false;
site.closeAllConnections();
ok('(the site is down)', await p.evaluate(() => fetch('version.txt', { cache: 'no-store' }).then(() => false, () => true)));
await p.close();
const views = [['', 'Open a table'], ['?physical', 'Start'], ['?players', 'No games yet'], ['?learn', 'The tiles'], ['?scan', 'By hand']];
await Promise.all(views.map(async ([q, text]) => {
  const v = await page();
  await v.goto(url + q);
  ok(`offline: ${q || 'the menu'}`, await seen(v.getByText(text)));
  await v.close();
}));
p = await page();
await p.goto(url);
await p.getByPlaceholder('Your name').fill('Ana');
await p.getByRole('button', { name: 'Open a table' }).click();
for (let i = 0; i < 3; i++) await p.locator('.addbot').first().click();
await p.getByRole('button', { name: 'Start game' }).click();
ok('offline: a game against bots', await seen(p.locator('.hand .slot')));
await p.waitForTimeout(500);
ok('offline: with its tiles', await p.locator('img[src*="tiles/"]').evaluateAll((l) => l.length > 5 && l.every((i) => i.naturalWidth > 0)));
const link = p.url();
await p.close();

// ---- opened again without the link, as from its icon ----
p = await page();
await p.goto(url);
const back = p.getByRole('button', { name: /Back to your table/ });
ok('a game left is on the menu', await seen(back));
if (process.env.SHOTS) await p.waitForTimeout(800), await p.screenshot({ path: `${process.env.SHOTS}/pwa-back.png` });
await back.click();
ok('and it goes on where it was', (await seen(p.locator('.hand .slot'))) && p.url() === link);

// ---- a deploy, while that game is open ----
up = true;
deploy = (f, body) => (f === 'index.html' ? String(body).replace('<title>', '<title>v2 ') : f === 'sw.js' ? String(body).replace(/BUILD = "[^"]+"/, 'BUILD = "v2"') : body);
const other = await page();
await other.goto(url);
ok('the next load is the new version', (await other.title()).startsWith('v2'));
await other.waitForFunction(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); return !!r.waiting; });
ok("the open game keeps its version's files", (await kept()).length === 2 && (await p.locator('.hand .slot').count()) > 0);
await p.close();
await other.close();
await new Promise((r) => setTimeout(r, 1000));
p = await page();
await p.goto(url);
await p.waitForFunction(async () => (await caches.keys()).length === 1);
up = false;
site.closeAllConnections();
await p.reload();
ok('once closed, the new version is the one kept', (await p.title()).startsWith('v2') && (await kept())[0][0] === 'riichi-v2');
ok('no page errors', !errors.length, errors.join(' | '));
await browser.close();
site.close();
const bad = checks.filter((c) => !c).length;
console.log(bad ? `${bad} FAILED` : 'all good');
process.exit(bad ? 1 : 0);
