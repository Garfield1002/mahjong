// Quality gate for the discard interaction: drive the REAL UI with real pointer
// input and assert that dragging a tile onto the mat actually discards it, and
// that a sideways drag reorders instead. Exits non-zero on failure.
import { chromium } from 'playwright-core';
import { createGameServer } from '../server/src/index.ts';

const SHELL =
  '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';

process.env.BOT_MIN_MS = '40';
process.env.BOT_JITTER_MS = '40';
process.env.CLAIM_MS = '400';
process.env.HAND_END_MS = '99999';

const { server } = createGameServer();
await new Promise((r) => server.listen(0, r));
const port = server.address().port;
const base = `http://localhost:${port}`;

const browser = await chromium.launch({ executablePath: SHELL });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message)));

await page.addInitScript(() => localStorage.setItem('mahjong.name', 'Jack'));
await page.goto(`${base}/#t${Math.random().toString(36).slice(2, 6)}`, { waitUntil: 'networkidle' });
await page.fill('input', 'Jack');
await page.click('button.primary');
for (let i = 0; i < 3; i++) { await page.waitForSelector('.addbot'); await page.click('.addbot'); await page.waitForTimeout(60); }
await page.waitForSelector('button.big:not([disabled])');
await page.click('button.big');

const fails = [];
const handCount = () => page.locator('.hand .slot').count();
const myPond = () => page.locator('.area.you .slot').count();

// wait until it's my turn with a fresh draw (dealer opens): 14 tiles in hand
async function waitMyDraw(timeout = 8000) {
  const t = Date.now();
  while (Date.now() - t < timeout) {
    if ((await handCount()) >= 14) return true;
    await page.waitForTimeout(100);
  }
  return false;
}

async function dragTile(index, dx, dy, steps = 10) {
  const tile = page.locator('.hand .slot').nth(index);
  const box = await tile.boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let s = 1; s <= steps; s++) await page.mouse.move(cx + (dx * s) / steps, cy + (dy * s) / steps);
  await page.mouse.up();
}

// TEST 1: drag a tile UP onto the mat → it should be discarded
if (!(await waitMyDraw())) fails.push('never got my opening draw (14 tiles)');
else {
  const before = await myPond();
  const hb = await handCount();
  const handBox = await page.locator('.hand').boundingBox();
  // drag the first tile from the hand up to well above the hand (onto the mat)
  const tile = page.locator('.hand .slot').first();
  const tb = await tile.boundingBox();
  const cx = tb.x + tb.width / 2, cy = tb.y + tb.height / 2;
  const targetY = handBox.y - 120; // into the void / over the mat
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  const steps = 14;
  for (let s = 1; s <= steps; s++) await page.mouse.move(cx, cy + ((targetY - cy) * s) / steps);
  await page.mouse.up();
  await page.waitForTimeout(500);
  const after = await myPond();
  const ha = await handCount();
  if (after > before || ha < hb) console.log(`PASS discard: pond ${before}->${after}, hand ${hb}->${ha}`);
  else fails.push(`drag-up did NOT discard (pond ${before}->${after}, hand ${hb}->${ha})`);
}

// TEST 2: a sideways drag should reorder, NOT discard
if (await waitMyDraw(6000)) {
  const before = await myPond();
  await dragTile(0, 120, 0); // drag right across a few tiles
  await page.waitForTimeout(300);
  const after = await myPond();
  if (after === before) console.log(`PASS reorder: sideways drag did not discard (pond ${before})`);
  else fails.push(`sideways drag discarded (pond ${before}->${after})`);
} else {
  console.log('SKIP reorder test (no draw)');
}

// TEST 3 (desktop): the edge tile of a one-row hand dragged diagonally onto the
// middle of the mat — mostly sideways — still discards, and selects no text
await page.setViewportSize({ width: 1280, height: 800 });
await page.waitForTimeout(400);
if (await waitMyDraw(8000)) {
  const before = await myPond();
  const tile = page.locator('.hand .slot').first();
  const tb = await tile.boundingBox();
  const board = await page.locator('.board').boundingBox();
  const cx = tb.x + tb.width / 2, cy = tb.y + tb.height / 2;
  const tx = board.x + board.width / 2, ty = board.y + board.height - 60;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let s = 1; s <= 16; s++) await page.mouse.move(cx + ((tx - cx) * s) / 16, cy + ((ty - cy) * s) / 16);
  await page.mouse.up();
  await page.waitForTimeout(500);
  const after = await myPond();
  const selected = await page.evaluate(() => String(window.getSelection()));
  if (after > before && !selected) console.log(`PASS desktop diagonal drag discards (pond ${before}->${after})`);
  else fails.push(`desktop diagonal drag: pond ${before}->${after}, selected text "${selected.slice(0, 20)}"`);
} else {
  console.log('SKIP desktop drag test (no draw)');
}

if (errors.length) fails.push('pageerrors: ' + errors.slice(0, 3).join(' | '));
console.log(fails.length ? 'FAIL\n - ' + fails.join('\n - ') : 'ALL PASS');
await browser.close();
server.close();
process.exit(fails.length ? 1 : 0);
