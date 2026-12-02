// Gate: the host keeps control of a table whose link is public (a stream).
// Locked tables turn newcomers away; the host hands a player's seat to a bot
// mid-game from the name plate; two tabs don't fight over a seat.
import { chromium } from 'playwright-core';
process.env.BOT_MIN_MS = '30';
process.env.BOT_JITTER_MS = '40';
const { createGameServer, tables } = await import('../server/src/index.ts');
const SHELL = '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const checks = [];
const ok = (name, cond, extra = '') => { checks.push(!!cond); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`); };

const { server } = createGameServer();
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;
const browser = await chromium.launch({ executablePath: SHELL });
const errors = [];
const open = async (name, w = 1280, h = 720, ctx = null) => {
  const c = ctx ?? (await browser.newContext({ viewport: { width: w, height: h } }));
  const p = await c.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript((n) => localStorage.setItem('mahjong.name', n), name);
  return { p, c };
};
const join = async (p, url) => {
  await p.goto(url, { waitUntil: 'networkidle' });
  await p.locator('button', { hasText: 'Join' }).click({ timeout: 1500 }).catch(() => {});
  await p.waitForTimeout(600);
};
const table = () => [...tables.values()].at(-1);

const { p: host, c: hostCtx } = await open('Streamer');
await host.goto(base + '/', { waitUntil: 'networkidle' });
await host.locator('button', { hasText: 'Join' }).click({ timeout: 1500 }).catch(() => {});
await host.waitForSelector('.addbot');
const url = host.url();
await host.click('.addbot');
await host.waitForTimeout(80);
await host.click('.addbot');
await host.waitForTimeout(80);
await host.locator('.segbtn', { hasText: 'Locked' }).click();
await host.waitForTimeout(150);

const { p: raider } = await open('Raider', 800, 600);
await join(raider, url);
ok('a locked table turns a newcomer away', (await raider.locator('h1').innerText()) === 'Table locked');
await host.locator('.segbtn', { hasText: 'Open' }).click();
await host.waitForTimeout(150);
await raider.reload({ waitUntil: 'networkidle' });
await raider.locator('button', { hasText: 'Join' }).click({ timeout: 1500 }).catch(() => {});
await raider.waitForTimeout(600);
ok('opened again, they sit down', table().seats.some((s) => s?.name === 'Raider'));

const { p: twin } = await open('Streamer', 800, 600);
await join(twin, url);
ok("someone else can't take a player's name", (await twin.locator('h1').innerText()) === 'Name taken');

await host.locator('button.big').click({ force: true });
await host.waitForSelector('.pseat.l');
await host.waitForTimeout(500);
await host.locator('.pseat').filter({ hasText: 'Raider' }).first().click();
await host.waitForTimeout(150);
ok("the host's menu opens on a player's plate", (await host.locator('.hostmenu').count()) === 1);
await host.locator('.hostmenu button', { hasText: 'bot' }).click();
await host.waitForTimeout(500);
ok('the player is removed', (await raider.locator('h1').innerText()) === 'Removed');
ok('a bot plays their seat', table().seats.filter((s) => s?.isBot).length === 3);
await raider.reload({ waitUntil: 'networkidle' });
await raider.waitForTimeout(600);
ok("and they can't come back", (await raider.locator('h1').innerText()) === 'Removed');

// the streamer opens the table in a second tab (same browser storage)
const tab2 = await hostCtx.newPage();
await tab2.goto(url, { waitUntil: 'networkidle' });
await tab2.waitForTimeout(800);
ok('a second tab takes the seat; the first says it plays elsewhere', (await host.locator('h1').innerText().catch(() => '')) === 'Playing elsewhere');
await host.waitForTimeout(3000);
ok('and stays put (no tug of war)', (await tab2.locator('.board').count()) === 1 && (await host.locator('h1').innerText().catch(() => '')) === 'Playing elsewhere');

// a learning table: labels on every tile, and the coach's plan and move
{
  const { p } = await open('Learner');
  await p.goto(base + '/', { waitUntil: 'networkidle' });
  await p.locator('button', { hasText: 'Join' }).click({ timeout: 1500 }).catch(() => {});
  await p.waitForSelector('.addbot');
  for (let i = 0; i < 3; i++) { await p.click('.addbot'); await p.waitForTimeout(80); }
  await p.locator('.rrow', { hasText: 'Learning' }).locator('.segbtn', { hasText: 'On' }).click();
  await p.waitForTimeout(150);
  ok('a learning table takes the relaxed clock', table().clockPreset === 'relaxed' && table().coach);
  await p.locator('button.big').click({ force: true });
  await p.waitForSelector('.hand .slot');
  ok('its tiles are labelled', (await p.locator('.hand .lbl').count()) > 0);
  await p.waitForSelector('.handbar.myturn', { timeout: 20000 });
  ok('the coach shows a plan', (await p.locator('.cp .route').innerText().catch(() => '')).length > 2);
  await p.locator('.cp button[aria-label="coach settings"]').click();
  await p.locator('.cp .seg button', { hasText: 'Tactics' }).click();
  await p.waitForTimeout(200);
  const move = await p.locator('.cp .move').innerText().catch(() => '');
  ok('+ Tactics names the move and why', /\w/.test(move) && move.length > 12, move);
}

ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
await browser.close();
server.close();
console.log(`${checks.filter(Boolean).length}/${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);
