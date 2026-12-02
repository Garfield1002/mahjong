// Desktop play from the keyboard, on a table with no clock: the lobby's Off,
// tile labels (L), the key card (?), throwing with End+↑ and D, a react
// (Shift+↑), the win chip (W), and Enter for Next on a result. Exits non-zero
// on failure. Run: npm run test:keys
import { chromium } from 'playwright-core';
process.env.BOT_MIN_MS = '120';
process.env.BOT_JITTER_MS = '40';
const { createGameServer, tables } = await import('../server/src/index.ts');
const checks = [];
const ok = (n, c, x = '') => { checks.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const { server } = createGameServer();
await new Promise((r) => server.listen(0, r));
const browser = await chromium.launch({ executablePath: '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell' });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message)));
await page.addInitScript(() => localStorage.setItem('mahjong.name', 'K'));
const tid = `keys${Math.random().toString(36).slice(2, 7)}`;
await page.goto(`http://localhost:${server.address().port}/#${tid}`);
await page.fill('input', 'K');
await page.click('button.primary');
for (let i = 0; i < 3; i++) { await page.waitForSelector('.addbot'); await page.click('.addbot'); await page.waitForTimeout(60); }
await page.locator('.rrow', { hasText: 'Clock' }).locator('.segbtn', { hasText: 'Off' }).click();
await page.waitForTimeout(150);
ok('the lobby sets no clock', tables.get(tid)?.clockPreset === 'off');
await page.click('button.big');
await page.waitForSelector('.hand .slot');

const pond = () => page.locator('.area.you .tile').count();
const myTurn = async () => {
  for (let i = 0; i < 300; i++) {
    if (await page.locator('.handbar.myturn').count()) return true;
    if (await page.locator('.overlay button.next').count()) await page.keyboard.press('Enter');
    await page.waitForTimeout(50);
  }
  return false;
};

await page.keyboard.press('l');
await page.waitForTimeout(100);
ok('L turns tile labels on', (await page.locator('.hand .lbl').count()) > 0);
await page.keyboard.press('?');
await page.waitForTimeout(100);
ok('? opens the key card', (await page.locator('[aria-label="keyboard"][role="dialog"]').count()) === 1);
await page.keyboard.press('Escape');
await page.waitForTimeout(100);
ok('Esc closes it', (await page.locator('[role="dialog"]').count()) === 0);
ok('the keys chip shows on a desktop', (await page.locator('.achip', { hasText: 'keys' }).count()) === 1);

ok('my turn comes', await myTurn());
ok('no clock bars on a table without a clock', (await page.locator('.ptimer, .clk').count()) === 0);
let before = await pond();
await page.keyboard.press('End');
await page.keyboard.press('ArrowUp');
await page.waitForTimeout(400);
ok('End then ↑ throws the last tile', (await pond()) === before + 1, `${before} -> ${await pond()}`);

ok('my turn comes again', await myTurn());
before = await pond();
await page.keyboard.press('d');
await page.waitForTimeout(400);
ok('D throws the drawn tile', (await pond()) === before + 1, `${before} -> ${await pond()}`);

await page.keyboard.press('Shift+ArrowUp');
await page.waitForTimeout(200);
ok('Shift+↑ sends heart eyes', (await page.locator('.stamp[aria-label="love"]').count()) === 1);
await page.keyboard.press('w');
await page.waitForTimeout(100);
ok('W turns the win chip on', (await page.locator('.achip.on', { hasText: 'win' }).count()) === 1);

// play on with D until a hand ends; Enter on the result moves to the next hand
const t = tables.get(tid);
let ended = false;
for (let i = 0; i < 600 && !ended; i++) {
  if (await page.locator('.overlay button.next').count()) { ended = true; break; }
  if (await page.locator('.handbar.myturn').count()) await page.keyboard.press('d');
  if (await page.locator('.calls').count()) await page.keyboard.press('x');
  await page.waitForTimeout(60);
}
ok('a hand ends', ended);
await page.waitForTimeout(900); // well past nothing: with no clock the result waits
const kyoku = () => { const s = t.engine.getState(); return `${s.phase}|${s.kyoku}|${s.honba}`; };
const k0 = kyoku();
ok('with no clock, the result waits', k0.startsWith('hand_end'), k0);
await page.keyboard.press('Enter');
await page.waitForTimeout(500);
ok('Enter is Next', !kyoku().startsWith('hand_end'), kyoku());

ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
await browser.close();
server.close();
const passed = checks.filter(Boolean).length;
console.log(`${passed}/${checks.length} checks passed`);
process.exit(passed === checks.length ? 0 : 1);
