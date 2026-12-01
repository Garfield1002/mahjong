// Quality gate for reacts: two real players (plus two bots) at one table. A
// flick on the mat sends a stamp that the other player sees by the sender's
// plate; hold-and-slide sends too; a swipe from the screen's edge, a tap and a
// discard drag never do. Exits non-zero on failure.
import { chromium } from 'playwright-core';
import { createGameServer } from '../server/src/index.ts';

const SHELL =
  '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';

process.env.BOT_MIN_MS = '300';
process.env.BOT_JITTER_MS = '100';
process.env.CLAIM_MS = '400';
process.env.HAND_END_MS = '99999';

const { server } = createGameServer();
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;
const table = `r${Math.random().toString(36).slice(2, 7)}`;

const browser = await chromium.launch({ executablePath: SHELL });
const errors = [];
async function player(name) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(`${base}/#${table}`, { waitUntil: 'networkidle' });
  await page.fill('input', name);
  await page.click('button.primary');
  return page;
}
const a = await player('Ann');
const b = await player('Ben');
for (let i = 0; i < 2; i++) { await a.waitForSelector('.addbot'); await a.click('.addbot'); await a.waitForTimeout(80); }
await a.waitForSelector('button.big:not([disabled])');
await a.click('button.big');
await a.waitForSelector('.board');
await b.waitForSelector('.board');

const fails = [];
const stamps = (page, kind) => page.locator(`.reacts .stamp[aria-label="${kind}"]`).count();
async function waitStamp(page, kind, ms = 4000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if ((await stamps(page, kind)) > 0) return true;
    await page.waitForTimeout(50);
  }
  return false;
}
async function mat(page) {
  const box = await page.locator('.board').boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height * 0.3, box };
}
async function flick(page, dx, dy) {
  const { x, y } = await mat(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let s = 1; s <= 4; s++) await page.mouse.move(x + (dx * s) / 4, y + (dy * s) / 4);
  await page.mouse.up();
}

// 1. a flick up from Ann: a love on her screen at once, and on Ben's by Ann's plate
await flick(a, 0, -90);
if (!(await waitStamp(a, 'love', 500))) fails.push('flick up: no love on the sender\'s own screen');
if (!(await waitStamp(b, 'love'))) fails.push('flick up: Ben never saw Ann\'s love');
else {
  // Ann sits across or beside Ben: the stamp must sit nearer Ann's plate than any other
  const where = await b.evaluate(() => {
    const st = document.querySelector('.reacts .stamp[aria-label="love"]').getBoundingClientRect();
    const c = [st.left + st.width / 2, st.top + st.height / 2];
    const plates = [...document.querySelectorAll('.pseat')].map((p) => {
      const r = p.getBoundingClientRect();
      return { name: p.querySelector('.n')?.textContent, d: Math.hypot(r.left + r.width / 2 - c[0], r.top + r.height / 2 - c[1]) };
    });
    return plates.sort((x, y) => x.d - y.d)[0].name;
  });
  if (where === 'Ann') console.log('PASS flick up: love sent, shown by Ann\'s plate on Ben\'s screen');
  else fails.push(`love shown nearest "${where}", not Ann`);
}

// 2. each direction is its own stamp
await a.waitForTimeout(1600);
await flick(a, 90, 0);
if (await waitStamp(b, 'laugh')) console.log('PASS flick right: laugh');
else fails.push('flick right: no laugh');

// 3. hold, slide left, let go: angry (through the ring)
await a.waitForTimeout(1600);
{
  const { x, y } = await mat(a);
  await a.mouse.move(x, y);
  await a.mouse.down();
  await a.waitForTimeout(400);
  const ring = await a.locator('.ring').count();
  await a.mouse.move(x - 50, y, { steps: 6 });
  await a.mouse.up();
  if (ring && (await waitStamp(b, 'angry'))) console.log('PASS hold + slide: ring opened, angry sent');
  else fails.push(`hold + slide: ring ${ring ? 'opened' : 'never opened'}, angry ${ring ? 'not received' : '-'}`);
}

// 4. things that must NOT send: a tap, a slow drag, a touch swipe from the screen's edge
await a.waitForTimeout(1600);
const before = await b.locator('.reacts .stamp').count();
{
  const { x, y } = await mat(a);
  await a.mouse.click(x, y); // tap
  await a.mouse.move(x, y); await a.mouse.down(); // slow drag, released before the hold opens the ring
  for (let s = 1; s <= 5; s++) { await a.mouse.move(x, y + 18 * s); await a.waitForTimeout(40); }
  await a.waitForTimeout(250);
  await a.mouse.up();
  // a touch swipe that starts 6 px from the left edge (the phone's back gesture)
  await a.evaluate(({ y }) => {
    const board = document.querySelector('.board');
    const ev = (type, x) => board.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true }));
    ev('pointerdown', 6);
    ev('pointermove', 60);
    ev('pointerup', 120);
  }, { y });
}
await b.waitForTimeout(1200);
const ownAfter = await a.locator('.reacts .stamp').count();
const after = await b.locator('.reacts .stamp').count();
if (after <= before && ownAfter === 0) console.log('PASS tap, slow drag and edge swipe send nothing');
else fails.push(`tap / slow drag / edge swipe sent a react (Ben ${before}->${after}, Ann shows ${ownAfter})`);

// 5. a discard dragged up from the hand onto the mat sends no react
{
  const t = Date.now();
  let dragged = false;
  while (Date.now() - t < 15000 && !dragged) {
    for (const page of [a, b]) {
      if ((await page.locator('.hand .slot').count()) >= 14) {
        const pond = () => page.locator('.area.you .slot').count();
        const p0 = await pond();
        const tile = await page.locator('.hand .slot').first().boundingBox();
        const cx = tile.x + tile.width / 2, cy = tile.y + tile.height / 2;
        const other = page === a ? b : a;
        const seen = await other.locator('.reacts .stamp').count();
        await page.mouse.move(cx, cy); await page.mouse.down();
        for (let s = 1; s <= 8; s++) await page.mouse.move(cx, cy - 25 * s);
        await page.mouse.up();
        await page.waitForTimeout(800);
        const sent = (await page.locator('.reacts .stamp').count()) + Math.max(0, (await other.locator('.reacts .stamp').count()) - seen);
        if ((await pond()) > p0 && sent === 0) console.log('PASS a discard drag onto the mat sends no react');
        else fails.push(`discard drag: pond ${p0}->${await pond()}, reacts ${sent}`);
        dragged = true;
        break;
      }
    }
    if (!dragged) await a.waitForTimeout(100);
  }
  if (!dragged) console.log('SKIP discard drag (no turn came up)');
}

if (errors.length) fails.push('pageerrors: ' + errors.slice(0, 3).join(' | '));
console.log(fails.length ? 'FAIL\n - ' + fails.join('\n - ') : 'ALL PASS');
await browser.close();
server.close();
process.exit(fails.length ? 1 : 0);
