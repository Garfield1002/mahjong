// The replay viewer: a finished game, reopened from a real browser, can be
// stepped through move by move and hand by hand, from any seat's side.
// Run: npm run build:client && npx tsx tools/test-replay.mjs
import { chromium } from 'playwright-core';
import { chooseBotAction } from '../engine/src/index.ts';
const { createGameServer, tables } = await import('../server/src/index.ts');
const { Table } = await import('../server/src/table.ts');
const checks = [];
const ok = (n, c, x = '') => { checks.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const { server } = createGameServer();
await new Promise((r) => server.listen(0, r));

// a finished East-only game, seat 0 belonging to the browser below
const id = 'rp' + Math.random().toString(36).slice(2, 8);
const t = new Table(id, { length: 'tonpuusen' });
for (let i = 0; i < 4; i++) t.addBot();
t.start();
tables.set(id, t);
for (let n = 0; n < 8000 && t.engine.getState().phase !== 'game_end'; n++) {
  const st = t.engine.getState();
  if (st.phase === 'hand_end') { t.recordHand(); t.advanceHand(); continue; }
  const seat = st.hand.sub === 'claim' ? t.engine.pendingClaimants()[0] : st.hand.turn;
  t.applyAction(seat, chooseBotAction(t.engine.publicView(seat)));
}
const token = crypto.randomUUID();
t.seats[0] = { token, name: 'Jack', ws: null, connected: false };
t.seats[1] = { token: crypto.randomUUID(), name: 'Mira', ws: null, connected: false };
t.recordHand(); // the game ends with these two at the table

const browser = await chromium.launch({ executablePath: '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell' });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message)));
await page.addInitScript(([id, token]) => { localStorage.setItem('mahjong.name', 'Jack'); localStorage.setItem(`mahjong.token.${id}`, token); }, [id, token]);
await page.goto(`http://localhost:${server.address().port}/#${id}`);

await page.waitForSelector('.replaybtn', { timeout: 8000 });
ok('the final standings offer a replay', true);
// your record on this device: shown, and counted once however often the end is seen
ok('your record shows on the standings', (await page.locator('.record').count()) === 1);
const games = () => page.evaluate(() => JSON.parse(localStorage.getItem('mahjong.stats') ?? '{}').games);
ok('the game is in your record', (await games()) === 1, String(await games()));
ok('Elo for the two people, none for the bots', (await page.locator('.podium .elo').count()) === 2, (await page.locator('.podium .elo').allInnerTexts()).join(' | '));
const ends = await page.evaluate(() => JSON.parse(localStorage.getItem('mahjong.games'))[0].seats.map((s) => s.score).join());
ok('the scores as a graph, one line each, down to the final scores', (await page.locator('.graph path').count()) === 4 && ends === [...t.engine.getState().standings].sort((a, b) => a.placement - b.placement).map((s) => s.score).join());
await page.waitForTimeout(1500);
if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/online-end.png` });
await page.reload();
await page.waitForSelector('.replaybtn', { timeout: 8000 });
ok('nor rate it again', (await page.evaluate(() => JSON.parse(localStorage.getItem('mahjong.games')).length)) === 1);
ok('a reload does not count it again', (await games()) === 1, String(await games()));
await page.click('.replaybtn');
await page.waitForSelector('.rctl', { timeout: 8000 });
const pos = async () => (await page.locator('.rctl .pos').innerText()).replace(/\s/g, '');
ok('the replay opens at the first move', (await pos()).startsWith('0/'), await pos());
ok('my starting hand is shown', (await page.locator('.hand .slot').count()) >= 13);
const pondSize = () => page.locator('.area .slot').count();
for (let i = 0; i < 6; i++) await page.click('[aria-label="forward one move"]');
ok('stepping forward fills the ponds', (await pondSize()) > 0, `${await pondSize()} discards after 6 steps (${await pos()})`);
await page.keyboard.press('ArrowDown');
const afterHand = await pos();
ok('next hand jumps ahead', Number(afterHand.split('/')[0]) > 6, afterHand);
const before = await page.locator('.hand').innerHTML();
const who = await page.locator('.rctl .sb').innerText();
await page.click('.rctl .sb');
await page.waitForTimeout(400);
ok("switching seat shows that player's hand", (await page.locator('.hand').innerHTML()) !== before && (await page.locator('.rctl .sb').innerText()) !== who, `${who} -> ${await page.locator('.rctl .sb').innerText()}`);
// every control fits on the smallest phone
await page.setViewportSize({ width: 320, height: 568 });
await page.waitForTimeout(300);
const xb = await page.locator('[aria-label="close replay"]').boundingBox();
ok('all replay controls fit at 320 px', !!xb && xb.x + xb.width <= 320, JSON.stringify(xb));
await page.setViewportSize({ width: 390, height: 844 });
await page.click('[aria-label="forward one move"]');
await page.click('[aria-label="previous hand"]'); // to this hand's start
ok('previous hand returns to the start of this hand', (await pos()) === afterHand, await pos());
await page.click('[aria-label="previous hand"]'); // at a hand's start: the hand before
ok('back to the start', (await pos()).startsWith('0/'), await pos());
ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
// at the end of a hand the result card covers the toolbar: closing still works
await page.keyboard.press('ArrowDown');
for (let i = 0; i < 400 && !(await page.locator('.overlay').count()); i++) await page.keyboard.press('ArrowRight');
ok('a hand-end result shows in the replay', (await page.locator('.overlay').count()) > 0);
await page.locator('.rb.x.float').click({ timeout: 3000 });
await page.waitForTimeout(300);
ok('closing returns to the standings', (await page.locator('.replaybtn').count()) === 1);

const failed = checks.filter((c) => !c).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
