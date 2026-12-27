// Scoring a photo of real tiles: the camera's two zones, a chosen photo, the
// tile editor, and the score. Run: npm run build:client && npx tsx tools/test-scan.mjs
// (SHOTS=dir keeps screenshots)
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
const { createGameServer } = await import('../server/src/index.ts');
const checks = [];
const ok = (n, c, x = '') => { checks.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  — ' + x : ''}`); };
const { server } = createGameServer();
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}/?scan`;
const browser = await chromium.launch({
  executablePath: '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${new URL('./fixtures/camera.mjpeg', import.meta.url).pathname}`],
});
const SHOTS = process.env.SHOTS;
const errors = [];
async function open(opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.size ?? { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2, permissions: opts.nocam ? [] : ['camera'], colorScheme: opts.light ? 'light' : 'dark' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e.message)));
  if (opts.nocam) await page.addInitScript(() => (navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error('no'))));
  await page.goto(url);
  return page;
}
const shot = async (p, n) => SHOTS && (await p.screenshot({ path: `${SHOTS}/${n}.png` }));
/** the row as text: 0 a red five, ' sideways, _ face down */
const row = (p, name) => p.locator(`.tiles[data-row=${name}] .slot`).evaluateAll((els) => els.map((e) => {
  const src = e.querySelector('img').getAttribute('src').match(/tiles\/(\w+)\.png/)[1];
  return (src === 'back' ? '_' : (src.endsWith('r') ? '0' : src[1]) + src[0]) + (e.classList.contains('side') ? "'" : '');
}).join(' '));
const total = (p) => p.locator('.total strong, .live.serif').textContent({ timeout: 2000 }).then((t) => t.replace(/\D/g, ''), () => null);
const why = (p) => p.locator('.why, .live').textContent({ timeout: 2000 }).catch(() => null);

// ---- by hand ----
let p = await open({ nocam: true });
await p.getByText('No camera').waitFor();
await shot(p, 'nocam');
await p.getByRole('button', { name: 'By hand' }).click();
const key = (t) => p.locator('.sheet .line').nth('mpsz'.indexOf(t[1])).locator('.tile').nth(t[0] === '0' ? 9 : Number(t[0]) - 1).click();
for (const t of '2m 3m 4m 4p 0p 6p 6s 7s 8s 3s 3s 6p 7p 8p'.split(' ')) await key(t);
ok('fourteen tiles entered', (await row(p, 'hand')) === '2m 3m 4m 4p 0p 6p 6s 7s 8s 3s 3s 6p 7p 8p', await row(p, 'hand'));
await p.getByRole('button', { name: 'Done' }).click();
ok('scores tanyao, pinfu, a red five', (await total(p)) === '5800', await total(p));
await p.getByRole('button', { name: 'Add a dora indicator' }).click();
await key('2s');
await p.getByRole('button', { name: 'Done' }).click();
ok('the dora counts: 5 han', (await total(p)) === '12000', await total(p));
ok('Houtei by ron, Haitei by tsumo', (await p.locator('.chips button').first().textContent()) === 'Houteilast discard');
await p.getByRole('button', { name: 'Tsumo' }).click();
await p.locator('.chips button', { hasText: 'Haitei' }).click();
ok('and it counts', (await p.locator('.score li b').allTextContents()).includes('Haitei'));
await shot(p, 'byhand');
await p.locator('.chips button', { hasText: 'Haitei' }).click();
await p.getByRole('button', { name: 'Ron' }).click();
await p.locator('.tiles[data-row=hand] .slot .tile').nth(12).click();
await shot(p, 'sheet');
await p.getByRole('button', { name: 'Rotate' }).click();
ok('a sideways tile makes a call', (await p.locator('.part.call').count()) === 1);
await p.getByRole('button', { name: 'Rotate' }).click();
await p.getByRole('button', { name: 'Remove' }).click();
ok('a removed tile is missed', (await why(p)) === '1 tile short', await why(p));
await p.getByRole('button', { name: 'Insert' }).click();
await key('7p');
ok('put back', (await total(p)) !== null, await row(p, 'hand'));

// ---- the camera ----
p = await open();
await p.locator('.shutter:not([disabled])').waitFor();
ok('two zones over the camera', (await p.locator('.zone.guide').count()) === 2);
await p.waitForTimeout(500);
await shot(p, 'camera');
{
  const [d, h] = await p.locator('.zone.guide').evaluateAll((l) => l.map((e) => e.getBoundingClientRect().toJSON()));
  ok('upright, it frames for a phone on its side', h.height > 2.5 * h.width && d.left > h.right - 1 && h.top >= 0 && h.bottom <= 844);
}
await p.locator('.shutter').click();
await p.locator('.shot img').waitFor();
await p.locator('.wait').waitFor({ state: 'detached', timeout: 30000 });
ok('the hand zone reads right', (await row(p, 'hand')) === "2p 2p 4m 0m 6m 6p 7p 8p' 3p' 1p 2p 7z 7z' 7z", await row(p, 'hand'));
ok('the dora zone reads right', (await row(p, 'dora')) === '0m', await row(p, 'dora'));
{
  const b = await p.locator('.shot').boundingBox();
  ok('the picture stands the right way up', b.width > 1.5 * b.height);
}
await shot(p, 'taken');
ok('no trouble reading', (await p.locator('.trouble').count()) === 0);

// ---- a photo ----
const PHOTO = new URL('./fixtures/hand.jpg', import.meta.url).pathname;
if (existsSync(PHOTO)) {
  const { want } = JSON.parse(await (await import('node:fs/promises')).readFile(PHOTO.replace('.jpg', '.json'), 'utf8'));
  for (const light of [false, true]) {
    p = await open({ nocam: true, light });
    const t = Date.now();
    await p.locator('input[type=file]').setInputFiles(PHOTO);
    await p.locator('.shot img').waitFor();
    await p.locator('.wait').waitFor({ state: 'detached', timeout: 60000 });
    if (!light) ok('the photo reads right', (await row(p, 'hand')) === want, `${await row(p, 'hand')} (${Date.now() - t} ms)`);
    if (!light) {
      ok('the sideways 8p won it; a chi and a pon', (await p.locator('.slot.win img').getAttribute('src')) === '/tiles/p8.png' && (await p.locator('.part.call').count()) === 2);
      ok('and it scores: chun, a red five', (await total(p)) === '2900', await total(p));
    }
    await shot(p, light ? 'photo-light' : 'photo');
  }
  // moving the hand zone off the tiles empties the row
  const z = await p.locator('.zone.live[aria-label="hand zone"]').boundingBox();
  await p.mouse.move(z.x + z.width / 2, z.y + z.height / 2);
  await p.mouse.down();
  await p.mouse.move(z.x + z.width / 2, z.y - 300, { steps: 5 });
  await p.mouse.up();
  await p.waitForTimeout(300);
  await p.locator('.wait').waitFor({ state: 'detached', timeout: 60000 });
  ok('a moved zone is read again', (await row(p, 'hand')) !== want);
  await p.getByRole('button', { name: 'Undo' }).click();
  ok('and can be taken back', (await row(p, 'hand')) === want);

  // a finger on the photo scrolls the page; only the zone's tab moves the zone
  await p.setViewportSize({ width: 390, height: 600 });
  const cdp = await p.context().newCDPSession(p);
  const swipe = async (x, y, dy) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (dy * i) / 8 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await p.waitForTimeout(500);
    await p.locator('.wait').waitFor({ state: 'detached', timeout: 60000 });
  };
  const h = await p.locator('.zone.live[aria-label="hand zone"]').boundingBox();
  await swipe(h.x + h.width / 2, h.y + h.height / 2, -80);
  ok('a swipe over the photo scrolls and keeps the hand', (await row(p, 'hand')) === want && (await p.locator('.page').evaluate((e) => e.scrollTop)) > 20);
  await p.locator('.page').evaluate((e) => (e.scrollTop = 0));
  const t = await p.locator('.zone.live[aria-label="hand zone"] .zl').boundingBox();
  await swipe(t.x + 10, t.y + 8, -70);
  ok('dragged by its tab, it moves', (await p.locator('.zone.live[aria-label="hand zone"]').boundingBox()).y < h.y - 20 && (await row(p, 'hand')) !== want);
  await p.getByRole('button', { name: 'Undo' }).click();
  await p.getByRole('button', { name: 'Retake' }).click();
  await p.getByRole('button', { name: 'Back to the hand' }).click();
  ok('back from Retake, photo and hand are still there', (await row(p, 'hand')) === want && (await p.locator('.shot img').count()) === 1);

  // what you tap stays in sight above the sheet
  for (const size of [{ width: 320, height: 568 }, { width: 390, height: 664 }, { width: 844, height: 390 }]) {
    p = await open({ nocam: true, size });
    await p.locator('input[type=file]').setInputFiles(PHOTO);
    await p.locator('.shot img').waitFor();
    await p.locator('.wait').waitFor({ state: 'detached', timeout: 60000 });
    await shot(p, `hand-${size.width}`);
    for (const [n, l] of [['the last tile', p.locator('.tiles[data-row=hand] .slot .tile').nth(12)], ['a dora', p.getByRole('button', { name: 'Add a dora indicator' })]]) {
      await l.click();
      await p.waitForTimeout(150);
      const [a, b] = await p.evaluate(() => ['.slot.on, .more.on', '.sheet'].map((q) => document.querySelector(q).getBoundingClientRect().toJSON()));
      const inSheet = await p.evaluate(() => document.querySelector('.sheet').contains(document.activeElement));
      ok(`${size.width}x${size.height}: ${n} shows beside the sheet`, a.top >= 0 && a.bottom <= size.height && (a.bottom <= b.top || a.right <= b.left) && inSheet, `${Math.round(a.top)}-${Math.round(a.bottom)}, sheet ${Math.round(b.top)}`);
      await shot(p, `sheet-${size.width}-${n === 'a dora' ? 'dora' : 'hand'}`);
      await p.keyboard.press('Escape');
    }
  }
}
// ---- a phone on its side ----
p = await open({ size: { width: 844, height: 390 } });
await p.locator('.shutter:not([disabled])').waitFor();
await p.waitForTimeout(400);
await shot(p, 'camera-flat');
await p.locator('.shutter').click({ timeout: 3000 }).catch(() => {});
ok('sideways, the picture can be taken', await p.locator('.shot img').waitFor({ timeout: 5000 }).then(() => true, () => false));
await p.locator('.wait').waitFor({ state: 'detached', timeout: 60000 });
await shot(p, 'taken-flat');
ok('no page errors', !errors.length, errors.join(' | '));
await browser.close();
server.close();
const bad = checks.filter((c) => !c).length;
console.log(bad ? `${bad} FAILED` : 'all good');
process.exit(bad ? 1 : 0);
