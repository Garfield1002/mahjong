// Playing without a server: two browsers, one hosting, over real WebRTC, from a
// static folder served under a sub-path as GitHub Pages does. Brings its own
// broker, so nothing here touches the public one. Run: npm run test:p2p
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { extname } from 'node:path';
import { PeerServer } from 'peer';

const ROOT = new URL('..', import.meta.url).pathname;
const checks = [];
const ok = (n, c, x = '') => { checks.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  — ' + x : ''}`); };

const broker = await new Promise((r) => { const s = PeerServer({ port: 0, host: '127.0.0.1', path: '/' }, (srv) => r(srv)); s.on('error', console.error); });
const sockets = new Set();
broker.on('connection', (s) => (sockets.add(s), s.on('close', () => sockets.delete(s))));
const env = { ...process.env, VITE_P2P: '1', VITE_BROKER: `127.0.0.1:${broker.address().port}` };
execFileSync('npm', ['-w', '@mahjong/client', 'run', 'build', '--', '--base', './', '--outDir', 'dist-p2p-test'], { cwd: ROOT, env, stdio: ['ignore', 'ignore', 'inherit'] });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const missing = [];
const site = createServer(async (q, r) => {
  const path = new URL(q.url, 'http://x').pathname;
  try {
    if (!path.startsWith('/mahjong/') || path.includes('..')) throw 0;
    const f = path.slice(9) || 'index.html';
    const body = await readFile(`${ROOT}client/dist-p2p-test/${f}`);
    r.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' }).end(body);
  } catch {
    if (!path.includes('favicon')) missing.push(path);
    r.writeHead(404).end();
  }
});
await new Promise((r) => site.listen(0, r));
const url = `http://localhost:${site.address().port}/mahjong/`;
const browser = await chromium.launch({ executablePath: '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell' });
const errors = [];
const person = async (label) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('dialog', (d) => d.accept());
  return page;
};
const sit = async (p, name) => { await p.getByPlaceholder('Your name').fill(name); await p.getByRole('button', { name: /^(Join|Open a table)$/ }).click(); };
const names = (p) => p.locator('.seats .nm').allTextContents();
const until = async (f, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await new Promise((r) => setTimeout(r, 100))) if (await f().catch(() => false)) return true; return false; };
const tiles = (p) => p.locator('.hand .slot').count();

const a = await person('host');
await a.goto(url);
await sit(a, 'Ana');
ok('the host sits at their own table', await until(async () => (await names(a))[0] === 'Ana'));
const link = await a.locator('.share input').inputValue();
ok('the link points into the folder', link.startsWith(`${url}#`), link);

const b = await person('guest');
await b.goto(link);
await sit(b, 'Ben');
ok('a friend joins over WebRTC', await until(async () => (await names(a))[1] === 'Ben' && (await names(b))[0] === 'Ana'), (await names(a)).join(', '));
ok('only the host has the host controls', (await b.locator('.addbot').count()) === 0 && (await a.locator('.addbot').count()) === 2);

// a friend whose network lets nothing through, and one with a link to a table nobody has open
const c = await person('blocked');
await c.addInitScript(() => { const R = RTCPeerConnection; window.RTCPeerConnection = class extends R { constructor(o) { super({ ...o, iceTransportPolicy: 'relay' }); } }; });
await c.goto(link);
await sit(c, 'Cat');
const d = await person('nobody');
await d.goto(`${url}#nobodyhere1`);
await sit(d, 'Dan');
const says = async (p, re) => re.test(await p.locator('.conn').textContent({ timeout: 500 }));
ok('until it is through, it says Connecting', /Connecting/.test(await c.locator('.big').textContent()));
ok('a table nobody has open: says so', await until(() => says(d, /host is away/)));
ok('no path between the networks: says so', await until(() => c.getByRole('heading', { name: "Can't reach the host" }).isVisible(), 25000));
ok('it shows each new try', await until(() => c.getByRole('button', { name: 'Trying…' }).isVisible(), 20000));
await c.screenshot({ path: `${ROOT}.shots/p2p-blocked.png` });
// a browser with no WebRTC, as a guest and as a host
const e = await person('no webrtc');
await e.context().addInitScript(() => { delete window.RTCPeerConnection; delete window.webkitRTCPeerConnection; });
await e.goto(link);
await sit(e, 'Eve');
ok('a browser that cannot connect: says so', await until(() => e.getByText("doesn't support direct connections").isVisible(), 5000));
await e.screenshot({ path: `${ROOT}.shots/p2p-unsupported.png` });
await e.waitForTimeout(2500);
ok('and it stays said', (await e.getByText("doesn't support direct connections").isVisible()) && (await e.locator('.conn').count()) === 0);
await e.goto('about:blank');
await e.goto(url);
await until(async () => (await names(e))[0] === 'Eve' || (await e.getByPlaceholder('Your name').isVisible()));
if (await e.getByPlaceholder('Your name').isVisible()) await sit(e, 'Eve');
ok('hosting from one: told that friends cannot join', (await until(() => e.getByText("Friends can't join.").isVisible())) && (await e.locator('.share').count()) === 0);
await e.screenshot({ path: `${ROOT}.shots/p2p-host-unsupported.png` });
const e2 = await e.context().newPage();
await e2.goto(e.url());
ok('its second tab: open in another tab', await until(() => says(e2, /another tab/), 20000));
await e.close();
ok('and takes the table over once that one closes', await until(async () => (await names(e2))[0] === 'Eve', 25000));
await e2.close();
await c.close();
await d.close();

// the broker is only an introduction
for (let i = 0; i < 2; i++) await a.locator('.addbot').first().click();
await a.getByRole('button', { name: 'Start game' }).click();
ok('both are dealt in', await until(async () => (await tiles(a)) >= 13 && (await tiles(b)) >= 13), `${await tiles(a)}, ${await tiles(b)}`);
await b.screenshot({ path: `${ROOT}.shots/p2p-guest.png` });
const seen = async (p) => p.locator('img[src*="tiles/"]').evaluateAll((e) => e.every((i) => i.complete && i.naturalWidth > 0));
ok('tile art loads from the folder', (await seen(b)) && !missing.length, missing.slice(0, 3).join(' '));

// the host reloads: the table comes back as it was, and the friend finds it again
await a.reload();
ok('the host reloads into the same game', await until(async () => (await tiles(a)) >= 13));
ok('the friend is reconnected', await until(async () => (await b.locator('.conn').count()) === 0 && (await tiles(b)) >= 13, 40000));
await b.reload();
ok('the friend reloads back to their seat', await until(async () => (await tiles(b)) >= 13, 30000));

// a second tab of the host's doesn't open a second table
const a2 = await a.context().newPage();
await a2.goto(link);
ok('the host in a second tab: same table, same seat', await until(async () => (await tiles(a2)) >= 13, 20000));
await a2.close();

// the broker goes away: the game goes on
await b.waitForTimeout(500);
broker.closeAllConnections?.();
for (const s of sockets) s.destroy();
broker.close();
const wall = (p) => p.evaluate(() => document.body.innerText.match(/(\d+)\s*left|×\s*(\d+)/)?.[0] ?? document.querySelectorAll('img').length);
ok('without the broker, moves still arrive', await until(async () => { const w = await wall(b); await b.waitForTimeout(3000); return (await wall(b)) !== w; }, 30000));
ok('and nobody is dropped', (await b.locator('.conn').count()) === 0 && (await tiles(b)) >= 1);

// the host leaves: said so
await a.close({ runBeforeUnload: false });
ok('the friend is told when the host is gone', await until(async () => /reconnecting|host is away|to find the host/.test(await b.locator('.conn').textContent({ timeout: 500 })), 40000));
ok('no page errors', !errors.length, errors.join(' | '));
await browser.close();
site.close();
const bad = checks.filter((c) => !c).length;
console.log(bad ? `${bad} FAILED` : 'all good');
process.exit(bad ? 1 : 0);
