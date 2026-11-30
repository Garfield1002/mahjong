// Play a REAL game in a headless browser and screenshot real states (not a demo):
// opening, discards piling up, melds, claim prompt, riichi, win screen.
import { chromium } from 'playwright-core';
import { createGameServer } from '../server/src/index.ts';
import { mkdirSync } from 'node:fs';

const SHELL =
  '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const OUT = process.argv[2] || '/tmp/real';
mkdirSync(OUT, { recursive: true });

process.env.BOT_MIN_MS = '60';
process.env.BOT_JITTER_MS = '80';
process.env.CLAIM_MS = '2500';
process.env.HAND_END_MS = '99999';

const { server } = createGameServer();
await new Promise((r) => server.listen(0, r));
const port = server.address().port;
const base = `http://localhost:${port}`;
const table = 'real' + Math.random().toString(36).slice(2, 6);

const browser = await chromium.launch({ executablePath: SHELL });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'dark' });
const errors = [];
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + (e.stack || e.message)));
page.on('console', (m) => m.type() === 'error' && errors.push('CONSOLE: ' + m.text()));

await page.addInitScript(() => localStorage.setItem('mahjong.name', 'Jack'));
await page.goto(`${base}/#${table}`, { waitUntil: 'networkidle' });
await page.fill('input', 'Jack');
await page.click('button.primary');
for (let i = 0; i < 3; i++) { await page.waitForSelector('.addbot'); await page.click('.addbot'); await page.waitForTimeout(80); }
await page.waitForSelector('button.big:not([disabled])');
await page.click('button.big');
await page.waitForSelector('.achip');

// the human plays itself: auto win + auto pass by default; we only override to
// capture specific states (a claim, a riichi) when they are offered.
async function enableAutos(which = ['win', 'pass', 'auto']) {
  for (const c of await page.locator('.achip').all()) {
    const label = (await c.innerText()).trim();
    if (which.includes(label) && !(await c.getAttribute('class'))?.split(/\s+/).includes('on')) {
      await c.click({ timeout: 800 }).catch(() => {});
    }
  }
}

const shots = {};
async function snap(name) {
  if (shots[name]) return;
  shots[name] = true;
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log('captured', name);
}

// drive: discard via drag, click Next, and grab states as they occur
async function dragFirst() {
  const box = await page.locator('.hand .slot').first().boundingBox().catch(() => null);
  if (!box) return;
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy); await page.mouse.down();
  await page.mouse.move(cx, cy - 70, { steps: 6 }); await page.mouse.up();
}

// auto-tsumogiri + auto-win so the human keeps playing, but NOT auto-pass, so a
// claim window actually appears for us to screenshot
await enableAutos(['win', 'auto']);
await page.waitForTimeout(400);
await snap('01-opening');
await dragFirst(); // kick the dealer's first discard; auto takes over after

const t0 = Date.now();
let maxDiscards = 0;
while (Date.now() - t0 < 55000) {
  await page.waitForTimeout(450);
  const info = await page.evaluate(() => {
    const txt = document.body.innerText;
    return {
      claim: !!document.querySelector('.calls'),
      meld: !!document.querySelector('.melds'),
      win: !!document.querySelector('.hero, .winhand'),
      riichiBanner: !!document.querySelector('.splash.riichi'),
      callBanner: !!document.querySelector('.splash.call'),
      next: !!document.querySelector('button.next'),
      slots: document.querySelectorAll('.slot').length,
    };
  });
  maxDiscards = Math.max(maxDiscards, info.slots);
  if (info.callBanner) await snap('07-call-banner');
  if (info.riichiBanner) await snap('06-riichi-banner');
  if (info.meld && info.slots > 16) await snap('04-midgame-melds');
  if (info.slots >= 24) await snap('03-discards-piling');
  if (info.win) { await snap('08-win'); break; }
  if (info.claim) {
    await snap('05-claim-prompt');
    await page.locator('.call.pass').click().catch(() => {}); // pass to continue
  }
  if (info.next) await page.locator('button.next').click().catch(() => {});
  await enableAutos(['win', 'auto']);
}
await snap('02-midgame');

console.log(JSON.stringify({ errors: errors.slice(0, 5), maxDiscards, captured: Object.keys(shots) }, null, 2));
await browser.close();
server.close();
process.exit(0);
