// Absent-player flow in a real browser: an idle player sees their clock bar,
// time-outs are played for them, then the bot takes the seat and an "I'm back"
// button appears; tapping it returns the seat. Fast clocks via env.
// Run: npm run build:client && npx tsx tools/test-away.mjs [screenshot-dir]
import { chromium } from 'playwright-core';
process.env.CLOCK_BASE_MS = '300';
process.env.CLOCK_BANK_MS = '700';
process.env.AWAY_AFTER = '2';
process.env.BOT_MIN_MS = '400';
process.env.BOT_JITTER_MS = '40';
const { createGameServer, tables } = await import('../server/src/index.ts');

const OUT = process.argv[2];
const checks = [];
const ok = (name, cond, extra = '') => { checks.push(!!cond); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`); };
const { server } = createGameServer();
await new Promise((r) => server.listen(0, r));
const browser = await chromium.launch({ executablePath: '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell' });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message)));
const tid = `away${Math.random().toString(36).slice(2, 7)}`;
await page.addInitScript(() => localStorage.setItem('mahjong.name', 'Idle'));
await page.goto(`http://localhost:${server.address().port}/#${tid}`);
await page.fill('input', 'Idle');
await page.click('button.primary');
for (let i = 0; i < 3; i++) { await page.waitForSelector('.addbot'); await page.click('.addbot'); await page.waitForTimeout(60); }
await page.click('button.big');
await page.waitForSelector('.hand .slot');

// play normally for a while first (the bar used to work only for the first
// decision of a table: its notion of "now" was frozen at mount)
await page.locator('.achip', { hasText: 'auto' }).click();
await page.waitForTimeout(4000);
await page.locator('.achip', { hasText: 'auto' }).click();
// the clock bar shows on my seat once the free time is spent
let sawClock = false;
for (let i = 0; i < 320 && !sawClock; i++) {
  // a hand that ended meanwhile waits on its result card: move on
  if (await page.locator('.overlay button.next').count()) await page.locator('.overlay button.next').click().catch(() => {});
  sawClock = (await page.locator('.pseat.b .clk').count()) > 0 && (await page.locator('.pseat.b .clk').evaluate((e) => getComputedStyle(e).opacity)) === '1';
  if (sawClock && OUT) await page.screenshot({ path: `${OUT}/clock.png` });
  await page.waitForTimeout(50);
}
if (!sawClock && process.env.DEBUG) console.log(await page.evaluate(() => ({ clk: document.querySelector('.pseat.b .clk')?.getAttribute('style'), myturn: !!document.querySelector('.handbar.myturn'), auto: [...document.querySelectorAll('.achip.on')].map((e) => e.textContent) })));
ok('my clock bar appears once the free time is spent', sawClock);

await page.waitForSelector('button.back', { timeout: 15000 }).catch(() => {});
const t = tables.get(tid);
ok('after repeated time-outs a bot plays my seat', t?.away[0] === true);
ok('"I\'m back" button is shown', (await page.locator('button.back').count()) === 1);
if (OUT) { await page.waitForTimeout(1200); await page.screenshot({ path: `${OUT}/away.png` }); }
ok('my name dims in the hub while away', (await page.locator('.pseat.b.away').count()) === 1);
await page.click('button.back');
await page.waitForTimeout(300);
ok('tapping it gives the seat back', t?.away[0] === false && (await page.locator('button.back').count()) === 0);
ok('no page errors', errors.length === 0, errors[0] ?? '');

await browser.close();
server.close();
const failed = checks.filter((c) => !c).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
