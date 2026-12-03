// Quick discards in a real game: double-tap a tile on your turn, and the
// keyboard (→ then Enter). Each must add a tile to your pond.
// Run: npm run build:client && npx tsx tools/test-quick.mjs
import { chromium } from 'playwright-core';
process.env.BOT_MIN_MS = '150';
process.env.BOT_JITTER_MS = '50';
const { createGameServer } = await import('../server/src/index.ts');
const checks = [];
const ok = (n, c, x = '') => { checks.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const { server } = createGameServer();
await new Promise((r) => server.listen(0, r));
const browser = await chromium.launch({ executablePath: '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell' });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message)));
await page.addInitScript(() => localStorage.setItem('mahjong.name', 'Q'));
await page.goto(`http://localhost:${server.address().port}/#quick${Math.random().toString(36).slice(2, 7)}`);
await page.fill('input', 'Q');
await page.click('button.primary');
for (let i = 0; i < 3; i++) { await page.waitForSelector('.addbot'); await page.click('.addbot'); await page.waitForTimeout(60); }
await page.click('button.big');
const pond = () => page.locator('.area.you .tile').count();
// (a hand that ended meanwhile waits on its result card: move on)
const myTurn = async () => {
  for (let i = 0; i < 300; i++) {
    if (await page.locator('.handbar.myturn').count()) return true;
    if (await page.locator('.overlay button.next').count()) await page.locator('.overlay button.next').click().catch(() => {});
    // a call on offer would sit out its clock: pass it
    else if (await page.locator('button.call.pass').count()) await page.locator('button.call.pass').click().catch(() => {});
    await page.waitForTimeout(50);
  }
  return false;
};

ok('my turn comes', await myTurn());
let before = await pond();
const tile = page.locator('.hand .slot').last();
await tile.click();
await page.waitForTimeout(120);
await tile.click();
await page.waitForTimeout(500);
ok('double-tap discards', (await pond()) === before + 1, `pond ${before} -> ${await pond()}`);

ok('my turn comes again', await myTurn());
before = await pond();
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(100);
ok('arrow key selects a tile', (await page.locator('.slot.kbsel').count()) === 1);
await page.keyboard.press('Enter');
await page.waitForTimeout(500);
ok('Enter discards it', (await pond()) === before + 1, `pond ${before} -> ${await pond()}`);
// a reload mid-hand goes straight back to the seat: no name screen
await page.reload();
await page.waitForSelector('.hand .slot', { timeout: 5000 }).catch(() => {});
ok('reload rejoins without the name screen', (await page.locator('.hand .slot').count()) > 0 && (await page.locator('.gate input').count()) === 0);
// keyboard calls: on an offered call, Esc passes and a digit picks an option
const demo = await browser.newPage({ viewport: { width: 1280, height: 800 } });
demo.on('pageerror', (e) => errors.push(String(e.message)));
for (const key of ['Escape', '2']) {
  await demo.goto(`http://localhost:${server.address().port}/?demo=multicall`);
  await demo.waitForSelector('.calls');
  await demo.keyboard.press(key);
  await demo.waitForTimeout(200);
  // a Pon (2) while Ron is on offer is held once: the key again calls it
  if (key === '2') {
    ok('a Pon key over a Ron asks first', (await demo.locator('.ronguard').count()) === 1);
    await demo.keyboard.press(key);
    await demo.waitForTimeout(200);
  }
  ok(`call prompt answered by the "${key}" key`, (await demo.locator('.calls').count()) === 0);
}
ok('no page errors', errors.length === 0, errors[0] ?? '');
await browser.close();
server.close();
const failed = checks.filter((c) => !c).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
