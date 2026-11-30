// Drive the REAL Svelte client in headless Chromium against a fast local server,
// capturing console/page errors and watching whether the game keeps progressing.
import { chromium } from 'playwright-core';
import { createGameServer } from '../server/src/index.ts';

const SHELL =
  '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';

process.env.BOT_MIN_MS = '30';
process.env.BOT_JITTER_MS = '40';
process.env.CLAIM_MS = '700';
process.env.HAND_END_MS = '400';

const { server } = createGameServer();
await new Promise((r) => server.listen(0, r));
const port = server.address().port;
const base = `http://localhost:${port}`;
const table = 'frz' + Math.random().toString(36).slice(2, 6);

const browser = await chromium.launch({ executablePath: SHELL });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });

const errors = [];
page.on('pageerror', (e) => { errors.push('PAGEERROR: ' + (e.stack || e.message)); });
page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE.ERROR: ' + m.text()); });

await page.addInitScript(() => localStorage.setItem('mahjong.name', 'Human'));
await page.goto(`${base}/#${table}`, { waitUntil: 'networkidle' });

// join
await page.fill('input', 'Human');
await page.click('button.primary');
// add 3 bots
for (let i = 0; i < 3; i++) {
  await page.waitForSelector('.addbot', { timeout: 4000 });
  await page.click('.addbot');
  await page.waitForTimeout(120);
}
// start
await page.waitForSelector('button.big:not([disabled])', { timeout: 4000 });
await page.click('button.big');
// enable auto so the client plays itself: win + pass + auto(tsumogiri)
await page.waitForSelector('.achip', { timeout: 6000 });
async function enableAutos() {
  const chips = await page.locator('.achip').all();
  for (const c of chips) {
    const label = (await c.innerText()).trim();
    if (['win', 'pass', 'auto'].includes(label)) {
      const on = (await c.getAttribute('class'))?.split(/\s+/).includes('on');
      if (!on) { try { await c.click({ timeout: 1000 }); } catch {} }
    }
  }
}
await enableAutos();
const onCount = await page.locator('.achip.on').count();
console.error(`autos on: ${onCount}`);
// kick off: drag a hand tile up to make the dealer's first discard; auto takes over
await page.waitForTimeout(300);
async function dragDiscard() {
  try {
    const box = await page.locator('.hand .slot').first().boundingBox();
    if (!box) return;
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx, cy - 70, { steps: 6 });
    await page.mouse.up();
  } catch {}
}
await dragDiscard();

// monitor progress: track min wall seen + round; detect a freeze (no change for 8s)
let last = '';
let stuckMs = 0;
let minWall = 999, hands = new Set();
const t0 = Date.now();
while (Date.now() - t0 < 60000) {
  await page.waitForTimeout(1000);
  const snap = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 400));
  const wall = Number((snap.match(/(\d+)\s*LEFT/) || [])[1] ?? NaN);
  if (!Number.isNaN(wall)) minWall = Math.min(minWall, wall);
  const rnd = (snap.match(/(East|South)\s*\d/) || [])[0];
  if (rnd) hands.add(rnd);
  // the result screen now waits for a tap — click Next to keep playing
  try { await page.locator('button.next').click({ timeout: 400 }); } catch {}
  // re-enable autos in case a new hand reset the controls / overlay intervened
  if (Date.now() - t0 > 2000) await enableAutos().catch(() => {});
  if (errors.length) break;
  if (snap === last) { stuckMs += 1000; } else { stuckMs = 0; last = snap; }
  if (stuckMs >= 8000) break;
}

const result = {
  errors: errors.slice(0, 5),
  froze: stuckMs >= 8000,
  stuckMs,
  elapsed: Date.now() - t0,
  minWall,
  roundsSeen: [...hands],
  lastText: last.slice(0, 220),
};
console.log(JSON.stringify(result, null, 2));

await browser.close();
server.close();
process.exit(errors.length || result.froze ? 1 : 0);
