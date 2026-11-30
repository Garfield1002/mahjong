// End-to-end UI gate: drive the REAL client in a headless browser through a full
// game and assert the things that have actually broken before. Exits non-zero on
// any failure. Run with: CLIENT_DIR=client/dist npx tsx tools/test-ui.mjs
import { chromium } from 'playwright-core';
import { createGameServer } from '../server/src/index.ts';

const SHELL =
  '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';

process.env.BOT_MIN_MS = '30';
process.env.BOT_JITTER_MS = '40';
process.env.CLAIM_MS = '600';
process.env.HAND_END_MS = '99999';

const checks = [];
const ok = (name, cond, extra = '') => { checks.push({ name, pass: !!cond, extra }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`); };

const { server } = createGameServer();
await new Promise((r) => server.listen(0, r));
const port = server.address().port;
const base = `http://localhost:${port}`;

const browser = await chromium.launch({ executablePath: SHELL });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.stack || e.message)));
page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()));

await page.addInitScript(() => localStorage.setItem('mahjong.name', 'Jack'));
await page.goto(`${base}/#g${Math.random().toString(36).slice(2, 6)}`, { waitUntil: 'networkidle' });
await page.fill('input', 'Jack');
await page.click('button.primary');
for (let i = 0; i < 3; i++) { await page.waitForSelector('.addbot'); await page.click('.addbot'); await page.waitForTimeout(50); }
await page.waitForSelector('button.big:not([disabled])');
await page.click('button.big');
await page.waitForSelector('.achip');
ok('lobby → game starts', true);

const handCount = () => page.locator('.hand .slot').count();
const myPond = () => page.locator('.area.you .slot').count();
async function enableAutos(which) {
  for (const c of await page.locator('.achip').all()) {
    const label = (await c.innerText()).trim();
    if (which.includes(label) && !(await c.getAttribute('class'))?.split(/\s+/).includes('on')) await c.click({ timeout: 600 }).catch(() => {});
  }
}

// 1) manual drag-to-discard on the opening draw
let drew = false;
for (let i = 0; i < 40 && !drew; i++) { if ((await handCount()) >= 14) drew = true; else await page.waitForTimeout(100); }
ok('opening draw reaches hand (14 tiles)', drew);
if (drew) {
  const before = await myPond(), hb = await handCount();
  const handBox = await page.locator('.hand').boundingBox();
  const tb = await page.locator('.hand .slot').first().boundingBox();
  const cx = tb.x + tb.width / 2, cy = tb.y + tb.height / 2, ty = handBox.y - 120;
  await page.mouse.move(cx, cy); await page.mouse.down();
  for (let s = 1; s <= 14; s++) await page.mouse.move(cx, cy + ((ty - cy) * s) / 14);
  await page.mouse.up(); await page.waitForTimeout(400);
  ok('drag tile onto mat discards it', (await myPond()) > before || (await handCount()) < hb, `pond ${before}->${await myPond()}`);
}

// 2) let it run; verify a claim is clickable, then keep flow (pass the rest) so a
//    full hand completes. assert no crash, calls resolve, hands advance, result shows.
await enableAutos(['win', 'auto']); // not pass → claim windows appear for us
async function dragDiscard() {
  // after a call some tiles are kuikae-banned: try tiles left to right until one goes
  const n = await handCount();
  for (let i = 0; i < n; i++) {
    const handBox = await page.locator('.hand').boundingBox();
    const tb = await page.locator('.hand .slot').nth(i).boundingBox().catch(() => null);
    if (!handBox || !tb) return;
    const cx = tb.x + tb.width / 2, cy = tb.y + tb.height / 2, ty = handBox.y - 120;
    await page.mouse.move(cx, cy); await page.mouse.down();
    for (let s = 1; s <= 12; s++) await page.mouse.move(cx, cy + ((ty - cy) * s) / 12);
    await page.mouse.up();
    await page.waitForTimeout(300);
    if ((await handCount()) < n) return;
  }
}
let rounds = new Set(), claimsClicked = 0, claimErrors = 0, wins = 0, nexts = 0, callVerified = false;
const t0 = Date.now();
while (Date.now() - t0 < 70000 && errors.length === 0) {
  await page.waitForTimeout(300);
  const info = await page.evaluate(() => ({
    round: (document.body.innerText.match(/(East|South)\s*\d/) || [])[0] || '',
    claim: !!document.querySelector('.calls'),
    hasCall: !!document.querySelector('.call:not(.pass)'),
    win: !!document.querySelector('.hero, .winhand'),
    next: !!document.querySelector('button.next'),
  }));
  if (info.round) rounds.add(info.round);
  if (info.claim) {
    if (!callVerified && info.hasCall) {
      await page.locator('.call:not(.pass)').first().click().catch((e) => { claimErrors++; console.log('CLAIM ERR', String(e).slice(0, 600)); });
      callVerified = true; claimsClicked++;
      await page.waitForTimeout(250);
      await dragDiscard(); // after an open call the player must discard manually
    } else {
      await page.locator('.call.pass').click().catch(() => {});
    }
    await page.waitForTimeout(150);
  }
  if (info.win) wins++;
  if (info.next) { await page.locator('button.next').click().catch(() => {}); nexts++; }
  await enableAutos(['win', 'auto']);
}
ok('no uncaught errors during full playthrough', errors.length === 0, errors.slice(0, 2).join(' | '));
ok('game advances through ≥2 rounds', rounds.size >= 2, [...rounds].join(','));
ok('a result screen appeared and Next advanced', nexts > 0 || wins > 0, `wins=${wins} nexts=${nexts}`);
ok('claim prompts were clickable without error', claimErrors === 0, `clicked ${claimsClicked} calls`);

const failed = checks.filter((c) => !c.pass);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
await browser.close();
server.close();
process.exit(failed.length ? 1 : 0);
