// Layout gate: play a real game until the ponds fill, then MEASURE them from the
// DOM and assert the things that have regressed visually — discards wrap into
// lines of 6 (not little squares), all four ponds use the same tile size, and the
// left/right ponds are mirror-symmetric. Exits non-zero on failure.
import { chromium } from 'playwright-core';
import { createGameServer } from '../server/src/index.ts';

const SHELL =
  '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
process.env.BOT_MIN_MS = '25';
process.env.BOT_JITTER_MS = '30';
process.env.CLAIM_MS = '300';
process.env.HAND_END_MS = '99999';

const checks = [];
const ok = (n, c, x = '') => { checks.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };

const { server } = createGameServer();
await new Promise((r) => server.listen(0, r));
const port = server.address().port;
const browser = await chromium.launch({ executablePath: SHELL });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message)));

await page.addInitScript(() => localStorage.setItem('mahjong.name', 'Jack'));
await page.goto(`http://localhost:${port}/#L${Math.random().toString(36).slice(2, 6)}`, { waitUntil: 'networkidle' });
await page.fill('input', 'Jack');
await page.click('button.primary');
for (let i = 0; i < 3; i++) { await page.waitForSelector('.addbot'); await page.click('.addbot'); await page.waitForTimeout(40); }
await page.waitForSelector('button.big:not([disabled])');
await page.click('button.big');
await page.waitForSelector('.achip');
// auto-play fully so ponds fill without manual input
async function enableAutos() {
  for (const c of await page.locator('.achip').all()) {
    const l = (await c.innerText()).trim();
    if (['win', 'pass', 'auto'].includes(l) && !(await c.getAttribute('class'))?.split(/\s+/).includes('on')) await c.click().catch(() => {});
  }
}
await enableAutos();
// kick the dealer's opening discard (auto only fires on the NEXT view)
await page.waitForTimeout(300);
try {
  const hb = await page.locator('.hand').boundingBox();
  const tb = await page.locator('.hand .slot').first().boundingBox();
  const cx = tb.x + tb.width / 2, cy = tb.y + tb.height / 2, ty = hb.y - 120;
  await page.mouse.move(cx, cy); await page.mouse.down();
  for (let s = 1; s <= 12; s++) await page.mouse.move(cx, cy + ((ty - cy) * s) / 12);
  await page.mouse.up();
} catch {}

// measure a pond: cluster slot rects into lines (rows or columns) and report the
// biggest line + the (sorted) slot dimensions
async function measure(sel) {
  return page.evaluate((s) => {
    // a tile mid-animation (one settling into its slot) is still scaled up: measure at rest
    document.getAnimations().forEach((a) => { try { a.finish(); } catch {} });
    const els = [...document.querySelectorAll(s)];
    const rects = els.map((e) => e.getBoundingClientRect());
    const near = (a, b) => Math.abs(a - b) < 8;
    const lineBy = (key) => {
      const lines = [];
      for (const r of rects) {
        const v = r[key] + (key === 'left' ? r.width : r.height) / 2;
        let line = lines.find((L) => near(L.v, v));
        if (!line) lines.push((line = { v, n: 0 }));
        line.n++;
      }
      return Math.max(0, ...lines.map((L) => L.n));
    };
    // tile size from an upright tile (a sideways riichi tile is wider than tall)
    const up = els.findIndex((e) => !e.classList.contains('side'));
    const w = up >= 0 ? Math.round(rects[up].width) : 0;
    const h = up >= 0 ? Math.round(rects[up].height) : 0;
    return { count: rects.length, maxRow: lineBy('top'), maxCol: lineBy('left'), w, h };
  }, sel);
}

// wait until every pond has enough discards to test a line of 6 somewhere
// (the grid only: the newest discard is held big beside it until the next one)
const t0 = Date.now();
let m = {};
while (Date.now() - t0 < 120000) {
  await page.waitForTimeout(400);
  m = {
    self: await measure('.area.you .grid .slot'),
    top: await measure('.area.top .grid .slot'),
    left: await measure('.area.left .grid .slot'),
    right: await measure('.area.right .grid .slot'),
  };
  if (m.self.count >= 6 && m.left.count >= 6 && m.right.count >= 6 && m.top.count >= 6) break;
  if (errors.length) break;
  await enableAutos(); // a new hand resets the toggles
  // auto-discard fires on the NEXT view after it's switched on: if it's our
  // turn and nothing moves, discard by hand once to get it going
  if (await page.locator('.handbar.myturn').count()) {
    const hb = await page.locator('.hand').boundingBox().catch(() => null);
    const tb = await page.locator('.hand .slot').last().boundingBox().catch(() => null);
    if (hb && tb) {
      const cx = tb.x + tb.width / 2, cy = tb.y + tb.height / 2, ty = hb.y - 120;
      await page.mouse.move(cx, cy); await page.mouse.down();
      for (let s = 1; s <= 12; s++) await page.mouse.move(cx, cy + ((ty - cy) * s) / 12);
      await page.mouse.up();
    }
  }
}
console.log('measured:', JSON.stringify(m));

const biggestLine = (p) => Math.max(p.maxRow, p.maxCol);
// 1) self pond: discards wrap into lines of up to 6 (not a 2-3 wide square)
ok('self pond fills a line of 6 before wrapping', m.self.count >= 6 && biggestLine(m.self) >= 6, `line=${biggestLine(m.self)} of ${m.self.count}`);
// 2) side ponds likewise (rotated): a line reaches 6
ok('left pond fills a line of 6', m.left.count >= 6 && biggestLine(m.left) >= 6, `line=${biggestLine(m.left)} of ${m.left.count}`);
ok('right pond fills a line of 6', m.right.count >= 6 && biggestLine(m.right) >= 6, `line=${biggestLine(m.right)} of ${m.right.count}`);
// 3) all four ponds use the same tile size
const sizes = [m.self, m.top, m.left, m.right].map((p) => `${p.w}x${p.h}`);
const sideSizesEqual = m.left.w === m.right.w && m.left.h === m.right.h;
ok('left/right ponds use identical tile size (symmetry)', sideSizesEqual, sizes.join(' '));
// 4) left and right are mirror-symmetric: same biggest-line
ok('left/right ponds mirror (same line length)', biggestLine(m.left) === biggestLine(m.right), `${biggestLine(m.left)} vs ${biggestLine(m.right)}`);
ok('no page errors', errors.length === 0, errors.slice(0, 1).join(''));

// 5) the centre plate never covers a pond, down to the smallest phones
const overlaps = (p) =>
  p.evaluate(() => {
    const R = (el) => el.getBoundingClientRect();
    const hub = R(document.querySelector('.hub'));
    return ['you', 'top', 'left', 'right'].filter((c) => {
      const a = R(document.querySelector('.area.' + c));
      return a.left < hub.right - 1 && hub.left < a.right - 1 && a.top < hub.bottom - 1 && hub.top < a.bottom - 1;
    });
  });
ok('live game 390x844: hub clear of every pond', (await overlaps(page)).length === 0, (await overlaps(page)).join(','));
for (const [w, h] of [[320, 568], [360, 640], [390, 844], [414, 736], [1024, 768], [1440, 900], [960, 800], [2560, 1440]]) {
  const p = await browser.newPage({ viewport: { width: w, height: h } });
  await p.goto(`http://localhost:${port}/?demo=late`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(400);
  const hit = await overlaps(p);
  ok(`demo ${w}x${h}: hub clear of every pond`, hit.length === 0, hit.join(','));
  // the waits slip never sits on a tile of any pond or meld (a late, three-row pond)
  await p.goto(`http://localhost:${port}/?demo=waits`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(600);
  const under = await p.evaluate(() => {
    const w = document.querySelector('.waits')?.getBoundingClientRect();
    if (!w) return -1;
    return [...document.querySelectorAll('.area .tile')].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.left < w.right && w.left < r.right && r.top < w.bottom && w.top < r.bottom;
    }).length;
  });
  ok(`demo ${w}x${h}: waits slip covers no tile`, under === 0, String(under));
  const fit = await p.evaluate(() => {
    const w = document.querySelector('.waits').getBoundingClientRect();
    const b = document.querySelector('.board').getBoundingClientRect();
    const rows = new Set([...document.querySelectorAll('.hand .slot')].map((e) => Math.round(e.getBoundingClientRect().top))).size;
    return { inside: w.left >= b.left && w.right <= b.right && w.top >= b.top && w.bottom <= b.bottom, rows };
  });
  ok(`demo ${w}x${h}: waits slip on the mat`, fit.inside);
  // wide screens: the hand in one row; phones: two rows of 7
  ok(`demo ${w}x${h}: hand rows`, fit.rows === (w >= 900 ? 1 : 2), String(fit.rows));
  // four calls and a full pond: every called tile inside your area (the fourth fell off once)
  await p.goto(`http://localhost:${port}/?demo=fourcalls`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(500);
  const calls = await p.evaluate(() => {
    const a = document.querySelector('.area.you').getBoundingClientRect();
    const ts = [...document.querySelectorAll('.area.you .meld .tile')].map((e) => e.getBoundingClientRect());
    return { n: ts.length, out: ts.filter((r) => r.left < a.left - 1 || r.right > a.right + 1 || r.top < a.top - 1 || r.bottom > a.bottom + 1).length };
  });
  ok(`demo ${w}x${h}: four calls all on the mat`, calls.n === 13 && calls.out === 0, `${calls.out} of ${calls.n} outside`);
  if (w <= 414) {
    // a Pon tapped while Ron is on offer is held once; the second tap calls
    await p.goto(`http://localhost:${port}/?demo=multicall`, { waitUntil: 'networkidle' });
    await p.waitForTimeout(600);
    await p.locator('.call', { hasText: 'Pon' }).first().click();
    await p.waitForTimeout(300);
    const held = (await p.locator('.ronguard').count()) === 1 && (await p.locator('.calls').count()) === 1;
    const g = await p.evaluate(() => {
      const r = document.querySelector('.ronguard').getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && [...document.querySelectorAll('.call')].every((c) => c.getBoundingClientRect().bottom > r.bottom);
    });
    await p.locator('.call', { hasText: 'Pon' }).first().click();
    await p.waitForTimeout(300);
    ok(`demo ${w}x${h}: a Pon over a Ron asks once, then calls`, held && g && (await p.locator('.calls').count()) === 0);
  }
  await p.close();
}

const failed = checks.filter((c) => !c).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
