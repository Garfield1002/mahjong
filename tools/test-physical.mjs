// Keeping the score of a real table: names, a ron by han and fu, a scanned
// tsumo, a draw, chombo, a corrected round, the end.
// Run: npm run test:physical (SHOTS=dir keeps screenshots)
import { chromium } from 'playwright-core';
const { createGameServer } = await import('../server/src/index.ts');
const checks = [];
const ok = (n, c, x = '') => { checks.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  — ' + x : ''}`); };
const { server } = createGameServer();
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}/?physical`;
const browser = await chromium.launch({
  executablePath: '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${new URL('./fixtures/camera.mjpeg', import.meta.url).pathname}`],
});
const SHOTS = process.env.SHOTS;
const errors = [];
async function open(size = { width: 390, height: 844 }, light = false, motion = false) {
  const ctx = await browser.newContext({ viewport: size, hasTouch: true, deviceScaleFactor: 2, reducedMotion: motion ? 'no-preference' : 'reduce', permissions: ['camera'], colorScheme: light ? 'light' : 'dark' });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(String(e.message)));
  await p.goto(url);
  return p;
}
const shot = async (p, n) => SHOTS && (await p.locator('.cutin, .yakuman').waitFor({ state: 'detached' }), await p.screenshot({ path: `${SHOTS}/${n}.png` }));
const btn = (p, name, exact = true) => p.getByRole('button', { name, exact });
const table = (p) => p.locator('.side').evaluateAll((els) => els.map((e) => `${e.querySelector('.seal, .w').getAttribute('aria-label')} ${e.querySelector('.pts').textContent.replace(/\D/g, '')}`).join(' | '));
const mid = (p) => p.locator('.mid h1').textContent();
const piles = (p) => p.locator('.pile b').allTextContents().then((l) => l.join(' '));
const card = (p, s) => p.locator(`.side[data-seat="${s}"] .card`);
const slot = (p, s) => p.locator(`.side[data-seat="${s}"] .slot`);

let p = await open();
for (const [i, n] of ['Aya', 'Ken', 'Mika', 'Bartholomew-Jo'].entries()) await p.locator('.seat input').nth(i).fill(n);
await shot(p, 'setup');
await btn(p, 'Start').click();
ok('four players, East first', (await table(p)) === '東 25000 | South 25000 | West 25000 | North 25000', await table(p));
await shot(p, 'table');

// each menu faces its player, inside the screen
for (const s of [0, 1, 2, 3]) {
  await card(p, s).click();
  const b = await p.locator('.menu').boundingBox();
  ok(`menu ${s} on the screen`, b.x >= 0 && b.y >= 0 && b.x + b.width <= 390 && b.y + b.height <= 844);
  if (s === 1) await shot(p, 'menu');
  await p.mouse.click(5, 300);
}

// Ken's riichi, ron from Aya, 3 han 40 fu
await slot(p, 1).click();
ok('a riichi stick comes off the score', (await table(p)).includes('South 24000') && (await piles(p)) === '0 1');
await card(p, 1).click();
await p.locator('.menu button', { hasText: 'Aya' }).click();
ok('no score, no save', await p.locator('.total .btn').isDisabled());
await btn(p, '3 han').click();
await btn(p, '40').click();
await shot(p, 'editor');
await btn(p, 'Save').click();
ok('5200 paid, the winds turn', (await table(p)) === 'North 19800 | 東 30200 | South 25000 | West 25000' && (await mid(p)) === 'East 2', await table(p));
await shot(p, 'after');

// Mika scans a tsumo; the camera's hand is a chun hand
await card(p, 2).click();
await btn(p, 'Tsumo').click();
await btn(p, 'Scan the hand').click();
await p.locator('.shutter:not([disabled])').waitFor();
await p.waitForTimeout(500);
await p.locator('.shutter').click();
await p.locator('.shot img').waitFor();
await p.locator('.wait').waitFor({ state: 'detached', timeout: 30000 });
ok('the table knows the seat, the round and the tsumo', (await p.getByText('Won by').count()) === 0 && (await p.getByText('Honba').count()) === 0);
await shot(p, 'scan');
await btn(p, 'Use').click();
const worth = await p.locator('.worth').textContent();
ok('the scanned hand is scored', /han/.test(worth), worth);
await shot(p, 'scanned');
await btn(p, 'Edit the hand').first().click();
ok('it opens again to be changed', (await p.locator('.tiles[data-row=hand] .slot').count()) === 14);
await btn(p, 'Use').click();
await btn(p, 'Save').click();
ok('a tsumo by South: the winds turn', (await mid(p)) === 'East 3' && (await table(p)).includes('東'), await table(p));

// a draw, each player saying tenpai
await slot(p, 2).click();
await btn(p, 'Draw').click();
await slot(p, 0).click();
await shot(p, 'draw');
const was = await table(p);
await btn(p, 'Save').click();
ok('tenpai is paid, the dealer stays, honba and a stick', (await mid(p)) === 'East 3' && (await piles(p)) === '1 1', `${was} → ${await table(p)}`);

// chombo changes points only, and can be undone
const kept = await table(p);
await card(p, 3).click();
await btn(p, 'Chombo').click();
ok('chombo: same hand again', (await mid(p)) === 'East 3' && (await piles(p)) === '1 1' && (await table(p)) !== kept);
await shot(p, 'chombo');
await btn(p, 'Undo').click();
ok('undone', (await table(p)) === kept);

// double ron by hand
await card(p, 0).click();
await p.locator('.menu button', { hasText: 'Mika' }).click();
await btn(p, 'Mangan').click();
await btn(p, 'Another winner').click();
await p.locator('section .han').nth(1).getByRole('button', { name: '2 han' }).click();
await shot(p, 'double');
await btn(p, 'Save').click();
ok('a double ron ends the hand', (await mid(p)) === 'East 4' && (await piles(p)) === '0 0', await table(p));

// correct the first round: the dealer won it instead, so every later wind moves
await btn(p, 'Rounds').click();
await shot(p, 'rounds');
await p.locator('.round').first().click();
await p.locator('.who').first().getByRole('button', { name: 'Aya' }).click();
await p.locator('.who').nth(1).getByRole('button', { name: 'Ken' }).click();
await shot(p, 'correct');
await btn(p, 'Save').click();
await btn(p, 'Table').click();
await btn(p, 'Rounds').click();
const labels = (await p.locator('.r').allTextContents()).join(' ');
ok('a corrected round moves everything after it', labels === '東1 東1+1 東2 東3+1', labels);
await p.locator('.round').nth(1).click();
await btn(p, 'Delete').click();
ok('a round deleted', (await p.locator('.round').count()) === 3);
await btn(p, 'Undo').click();
ok('and back', (await p.locator('.round').count()) === 4);
await p.locator('.round').nth(1).click();
await btn(p, 'Add a round before').click();
await btn(p, 'Cancel').click();
ok('a cancelled insert adds nothing', (await p.locator('.round').count()) === 4);
await btn(p, 'Adjust points').click();
await btn(p, 'Aya: 1000 more').click();
await btn(p, 'Save').click();
ok('points adjusted', (await p.locator('.round').count()) === 5);

await btn(p, 'Table').click();
const now = await table(p);
await p.reload();
ok('a reload keeps the game', (await table(p)) === now, now);
await btn(p, 'Rounds').click();
await btn(p, 'End the game').click();
await shot(p, 'final');
ok('final places', (await p.locator('ol li').count()) === 4);
await p.reload();
ok('a finished game is still finished after a reload', (await p.locator('ol li').count()) === 4);
await btn(p, 'Rounds').click();
await btn(p, 'Adjust points').click();
await btn(p, 'Ken: 100 more').click();
await btn(p, 'Save').click();
await btn(p, 'Table').click();
ok('and after points are adjusted', (await p.locator('ol li').count()) === 4);
await btn(p, 'Rounds').click();
await btn(p, 'Names and rules').click();
await btn(p, 'Save').click();
ok('and after names are', (await p.locator('ol li').count()) === 4);
await btn(p, 'Rounds').click();
await p.locator('.round').last().click();
await btn(p, 'Delete').click();
await btn(p, 'Table').click();
await btn(p, 'Play on').click();
ok('and on', (await table(p)) === now);

// a hand won on riichi alone, entered tile by tile, then changed around it
p = await open();
await btn(p, 'Start').click();
await slot(p, 1).click();
await card(p, 1).click();
await p.locator('.menu button').nth(3).click();
await btn(p, 'Scan the hand').click();
await btn(p, 'By hand').click();
for (const t of '1m 1m 1m 4p 5p 6p 7s 8s 9s 2s 3s 4s 9m 9m'.split(' ')) await p.locator('.sheet .line').nth('mpsz'.indexOf(t[1])).locator('.tile').nth(t[0] - 1).click();
await btn(p, 'Done').click();
await btn(p, 'Use').click();
ok('riichi comes from the table', (await p.locator('.yaku').textContent()) === 'Riichi', await p.locator('.yaku').textContent());
await p.locator('.who').first().getByRole('button', { name: 'West' }).click();
ok('another winner did not declare it: no yaku, no save', (await p.locator('.total .btn').textContent()) === 'No yaku' && (await p.locator('.total .btn').isDisabled()));
await shot(p, 'noyaku');
await p.locator('.who').first().getByRole('button', { name: 'South' }).click();
await btn(p, 'Save').click();
ok('put back, it saves', (await mid(p)) === 'East 2');
await btn(p, 'Rounds').click();
await btn(p, 'Adjust points').click();
await btn(p, 'East: 1000 more').click();
await btn(p, 'Save').click();
await btn(p, 'Undo').click();
ok('Undo takes back only the adjustment', (await p.locator('.round').count()) === 1);

// ended too early, then played on: the last hand still ends it
p = await open();
await btn(p, 'Start').click();
await btn(p, 'Rounds').click();
await btn(p, 'End the game').click();
await btn(p, 'Play on').click();
for (let i = 0; i < 7; i++) (await btn(p, 'Draw').click(), await btn(p, 'Save').click());
await card(p, 1).click();
await btn(p, 'Tsumo').click();
await btn(p, 'Mangan').click();
await btn(p, 'Save').click();
ok('played on after an early end, South 4 ends it', (await p.locator('ol li').count()) === 4);

// other screens: the four cards never meet, nor the middle
const screens = [[320, 568], [844, 390], [768, 1024], [1280, 800]].map(async ([w, h]) => {
  const p = await open({ width: w, height: h }, true);
  await btn(p, 'Start').click();
  const r = await p.locator('.side, .mid').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
  const meet = r.some((a, i) => r.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
  ok(`${w}x${h}: nothing overlaps`, !meet && r.every((a) => a.left >= 0 && a.top >= 0 && a.right <= w && a.bottom <= h));
  await shot(p, `table-${w}`);
  await btn(p, 'Draw').click();
  await btn(p, 'Save').click();
  const [m, ...c] = await p.locator('.mid .btn, .slot').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON())).then((l) => [l.filter((_, i) => i > 3), ...l.slice(0, 4)]);
  ok(`${w}x${h}: Undo is clear of the sticks`, m.length === 3 && m.every((a) => c.every((b) => a.left >= b.right - 1 || b.left >= a.right - 1 || a.top >= b.bottom - 1 || b.top >= a.bottom - 1)));
  await shot(p, `undo-${w}`);
  await btn(p, 'Undo').click();
  await card(p, 1).click();
  await shot(p, `menu-${w}`);
  const b = await p.locator('.menu').boundingBox();
  ok(`${w}x${h}: the menu fits`, b.x >= 0 && b.y >= 0 && b.x + b.width <= w && b.y + b.height <= h);
  await btn(p, 'Tsumo').click();
  await btn(p, '2 han').click();
  await shot(p, `editor-${w}`);
});
// with motion: the win faces its winner, the table waits for it, then the points move
async function punch() {
const p = await open(undefined, false, true);
for (const [i, n] of ['Aya', 'Ken', 'Mika', 'Jo'].entries()) await p.locator('.seat input').nth(i).fill(n);
await btn(p, 'Start').click();
await p.waitForTimeout(600);
const snap = async (n) => SHOTS && (await p.screenshot({ path: `${SHOTS}/${n}.png` }));
const calm = async () => (await p.locator('.cutin, .yakuman, .hold').first().waitFor({ state: 'detached', timeout: 12000 }), await p.waitForTimeout(900));
await slot(p, 2).click();
const called = await p.locator('.cutin').evaluate((e) => `${e.style.transform} ${e.textContent}`);
ok('a riichi is called out, facing its player', /rotate\(180deg\)/.test(called) && called.includes('Mika'), called.replace(/\s+/g, ' '));
await p.waitForTimeout(500);
await snap('punch-riichi');
await calm();
await card(p, 1).click();
await p.locator('.menu button', { hasText: 'Aya' }).click();
await btn(p, 'Haneman').click();
await btn(p, 'Save').click();
await p.locator('.cutin.t1.across').waitFor();
const still = await table(p);
ok('a haneman: its cut-in, the old scores until it ends', still.startsWith('東 25000'), still);
await p.waitForTimeout(1000);
await snap('punch-haneman');
await p.locator('.fly').first().waitFor();
await p.waitForTimeout(350);
await snap('punch-pay');
await calm();
ok('then the points move', (await table(p)) === 'North 13000 | 東 38000 | South 24000 | West 25000', await table(p));
await card(p, 3).click();
await btn(p, 'Tsumo').click();
await btn(p, 'Yakuman').click();
await btn(p, 'Save').click();
await p.waitForTimeout(2600);
await snap('punch-yakuman');
ok('a yakuman has its scene, on the screen', await p.locator('.yakuman .scroll').evaluate((e) => { const b = e.getBoundingClientRect(); return b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight; }));
await calm();
await btn(p, 'Draw').click();
await btn(p, 'Save').click();
await p.waitForTimeout(700);
await snap('punch-draw');
await calm();
await btn(p, 'Rounds').click();
await btn(p, 'End the game').click();
await p.waitForTimeout(2600);
await snap('punch-final');
const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('mahjong.games') ?? '[]'));
ok('the game is in the ratings', (await saved()).length === 1 && (await p.locator('.elo').count()) === 4 && (await p.locator('.chart path').count()) === 4);
await btn(p, 'Play on').click();
ok('played on, it is not', (await saved()).length === 0);
await btn(p, 'Rounds').click();
await btn(p, 'End the game').click();
await p.getByRole('link', { name: 'Players' }).click();
await p.locator('.ranks .row').nth(1).waitFor();
ok('Players: Jo leads', /^1\s*Jo/.test(await p.locator('.ranks .row').nth(1).innerText()), await p.locator('.ranks .row').nth(1).innerText());
await p.getByRole('button', { name: /^Delete the game/ }).click();
ok('a game deleted', (await saved()).length === 0);
await btn(p, 'Undo').click();
ok('and back', (await saved()).length === 1);
await p.goto(url);
await btn(p, 'New game').click();
await p.locator('.seat input').nth(3).fill('');
ok('a known player is one tap away', (await p.locator('.known button').allTextContents()).join() === 'Jo');
await btn(p, 'Jo').click();
ok('and sits down', (await p.locator('.seat input').nth(3).inputValue()) === 'Jo');
}
// what a hand changed stays by the scores until the next one is in
async function changes() {
  const p = await open();
  for (const [i, n] of ['Aya', 'Ken', 'Mika', 'Bartholomew-Jo'].entries()) await p.locator('.seat input').nth(i).fill(n);
  await btn(p, 'Start').click();
  await p.clock.install();
  const by = () => p.locator('.card em').allTextContents().then((l) => l.map((t) => t.replace(/[^\d+−]/g, '')).join(' '));
  ok('nothing changed yet', (await by()) === '');
  await card(p, 3).click();
  await btn(p, 'Tsumo').click();
  await btn(p, 'Mangan').click();
  await btn(p, 'Save').click();
  const won = '−4000 −2000 −2000 +8000';
  ok('a mangan by the scores', (await by()) === won, await by());
  await p.clock.runFor(10 * 60_000);
  ok('still there ten minutes on, Undo gone', (await by()) === won && !(await btn(p, 'Undo').count()), await by());
  await shot(p, 'changes');
  await slot(p, 0).click();
  await btn(p, 'Draw').click();
  await btn(p, 'Cancel').click();
  ok('and after a riichi and a draw called off', (await by()) === won, await by());
  await p.reload();
  await card(p, 0).waitFor();
  ok('and when the page is opened again', (await by()) === won, await by());
  await btn(p, 'Draw').click();
  await btn(p, 'Save').click();
  ok('until the next hand is in', (await by()) === '+2000 −1000 −1000 −1000', await by());
}
await Promise.all([...screens, punch(), changes()]); // each on its own page
ok('no page errors', !errors.length, errors.join(' | '));
await browser.close();
server.close();
const bad = checks.filter((c) => !c).length;
console.log(bad ? `${bad} FAILED` : 'all good');
process.exit(bad ? 1 : 0);
