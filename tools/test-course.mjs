// Quality gate for the course (/?learn): drive it in a real browser like a
// beginner would — the menu, reading cards, a quiz, a lesson at the table
// (a wrong move refused with the coach's word, the right one played, the win),
// on to the next lesson, and the practice game with its Hint. Exits non-zero on
// failure. OUT=dir saves screenshots.
import { chromium } from 'playwright-core';
import { createGameServer } from '../server/src/index.ts';

const SHELL =
  '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const OUT = process.env.OUT;

const { server } = createGameServer();
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;
const browser = await chromium.launch({ executablePath: SHELL });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: OUT ? 2 : 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message)));
const fails = [];
const ok = (name, cond, extra = '') => (cond ? console.log(`PASS ${name}`) : fails.push(`${name} ${extra}`));
const shot = async (name) => OUT && page.screenshot({ path: `${OUT}/course-${name}.png` });

await page.goto(`${base}/?learn`, { waitUntil: 'networkidle' });
await page.waitForSelector('text=Learn to play');
await page.evaluate(() => document.fonts.ready);
await shot('menu');
ok('the menu lists ten lessons, the two app lessons and the practice game', (await page.locator('ol .row').count()) === 13);

// lesson 2: A winning hand
await page.locator('ol .row', { hasText: 'A winning hand' }).click();
await page.waitForSelector('h2:has-text("Four sets and a pair")');
await shot('card');
await page.click('button.next');
await page.waitForSelector('h2:has-text("Which of these is a set?")');
await page.locator('.opt').nth(0).click(); // wrong on purpose
ok('a wrong quiz answer is marked and explained', (await page.locator('.opt.wrong').count()) === 1 && (await page.locator('.why:not(.ok)').count()) === 1);
await shot('quiz');
await page.click('button.next');
await page.waitForSelector('h2:has-text("Your turn")');
await page.click('button.next');

// at the table
await page.waitForSelector('.coach');
await page.waitForTimeout(300);
await shot('table');
ok('the coach says what to do', /East wind/.test(await page.locator('.coach p').innerText()));
// a double-tap on one element (the first tap may change what a selector matches)
const tap2 = async (loc) => {
  const el = await loc.elementHandle();
  await el.click();
  await page.waitForTimeout(90);
  await el.click();
};
// a wrong discard: the 1 of characters (part of a run), the first tile
await tap2(page.locator('.hand .slot').first());
await page.waitForTimeout(250);
ok('a wrong discard is refused with the coach’s word', (await page.locator('.coach.nope').count()) === 1 && (await page.locator('.area.you .slot').count()) === 0);
await shot('nope');
// the right one: the tile the coach lit up
const lit = page.locator('.hand .slot:has(.tile.spot)');
ok('the tile to discard is lit', (await lit.count()) === 1);
await tap2(lit.first());
await page.waitForTimeout(300);
ok('the right discard is played', (await page.locator('.area.you .slot').count()) === 1);
// the others play, then the winning draw: Tsumo
await page.waitForSelector('button.btn.win', { timeout: 8000 }).catch(() => {});
ok('the winning tile arrives and Tsumo is offered', (await page.locator('button.btn.win').count()) === 1);
await shot('tsumo');
await page.click('button.btn.win');
await page.waitForSelector('.overlay .panel', { timeout: 5000 });
await page.waitForTimeout(900);
await shot('result');
ok('the result card shows the win', /Tsumo/i.test(await page.locator('.overlay .panel').innerText()));
await page.click('.overlay button.next');
await page.waitForSelector('h2:has-text("Tsumo!")');
await page.click('button.next');
// on to the next lesson, and the last one is ticked in the menu later
await page.waitForSelector('h2:has-text("Keep what works together")', { timeout: 3000 }).catch(() => {});
ok('finishing a lesson goes straight on to the next', (await page.locator('h2:has-text("Keep what works together")').count()) === 1);
await page.click('button.x');
ok('the finished lesson is ticked', (await page.locator('.row.done').count()) === 1);
ok('progress is kept on the device', (await page.evaluate(() => localStorage.getItem('mahjong.course'))) === '["hand"]');

// the practice game
await page.locator('.row.practice').click();
await page.waitForSelector('.board');
await page.waitForTimeout(600);
await shot('practice');
ok('the practice game opens with the coach', /short game against three bots/.test(await page.locator('.cp .note').first().innerText()));
ok('the coach shows the plan for the hand', (await page.locator('.cp .route').innerText()).length > 2);
ok('a new hand opens with the plan’s sentence', (await page.locator('.cp .reason, .cp .intro').count()) >= 1);
await page.locator('.cp .head .k').click();
await page.waitForTimeout(200);
await shot('tactics');
ok('+ Tactics groups the hand for you', (await page.locator('.hand .slot.g').count()) >= 2);
const why = await page.locator('.cp .move .why').innerText();
ok('+ Tactics: a short move and why', why.length > 5 && why.length < 80, why);
const pick = page.locator('.cp .move .t .tile');
ok('the move shows the tile', (await pick.count()) === 1);
await page.locator('.cp .more').click();
ok('why? opens the long reason', (await page.locator('.cp .long').innerText()).length > 30);
// pick out a tile that isn't the coach's: why not that one
await page.locator('.hand .slot .tile').first().click();
await page.waitForTimeout(250);
const act = await page.locator('.cp .move b').innerText();
const whyNot = await page.locator('.cp .move .why').innerText();
ok('tapping another tile: why not that one', /Not the/.test(act) || whyNot === why, `${act} / ${whyNot}`);
await shot('why-not');
// throw the tile you tapped (the first one, already picked out): the coach may say it went against the plan
await page.locator('.hand .slot .tile').first().click();
await page.waitForTimeout(300);
if (!(await page.locator('.area.you .slot').count())) await page.locator('.hand .slot .tile').first().dblclick().catch(() => {});
await page.waitForTimeout(3500);
ok('the bots play after you', (await page.locator('.area.right .slot').count()) >= 1);
await shot('verdict');
ok('the result card or the panel still reads', (await page.locator('.cp, .overlay').count()) >= 1);
// a route with a yaku opens its card
const yk = page.locator('.cp .yk');
if (await yk.count()) {
  await yk.click();
  await page.waitForTimeout(200);
  ok('the route’s yaku opens its card, with an example hand', (await page.locator('.scrim .card .hand .tile').count()) === 14);
  await shot('yakucard');
  await page.keyboard.press('Escape');
}
// the seal cycles: tactics → the seal alone → strategy
await page.locator('.cp .head .k').click();
await page.waitForTimeout(150);
ok('the seal folds the coach to the corner', (await page.locator('button.seal').count()) === 1 && (await page.locator('.cp .head').count()) === 0);
await page.locator('button.seal').click();
await page.waitForTimeout(150);
ok('and a tap brings the strategy back', (await page.locator('.cp .route').count()) === 1 && (await page.locator('.cp .move').count()) === 0);
await page.click('button.leave');
await page.waitForSelector('text=Learn to play');

// every lesson opens: read through its cards (answering quizzes) to its table or its end
{
  const titles = await page.locator('ol .row b').allInnerTexts();
  let opened = 0;
  for (const t of titles.filter((x) => x !== 'Practice game')) {
    await page.locator('ol .row', { hasText: t }).first().click();
    for (let i = 0; i < 12; i++) {
      if (await page.locator('.board').count()) break;
      if (await page.locator('.opt:not([disabled])').count()) await page.locator('.opt').first().click();
      if (!(await page.locator('button.next').count())) break;
      await page.click('button.next');
      await page.waitForTimeout(60);
    }
    const atTable = (await page.locator('.board').count()) > 0;
    if (atTable) {
      await page.waitForSelector('.coach', { timeout: 3000 }).catch(() => {});
      if (await page.locator('.coach').count()) opened++;
      else fails.push(`lesson "${t}": no coach at the table`);
      await page.click('button.leave');
    } else {
      opened++;
      if (!(await page.locator('text=Learn to play').count())) await page.click('button.x');
    }
    await page.waitForSelector('text=Learn to play');
  }
  ok('every lesson opens and reaches its table (with the coach) or its end', opened === titles.length - 1, `${opened}/${titles.length - 1}`);
}

// the whole course, played like a beginner who follows the coach: every lesson
// to its end, chained (a lesson's end opens the next), back to the menu with all
// ten ticked. A "Next" the coach forgets, or a lit tile that isn't there, stalls it.
{
  await page.evaluate(() => localStorage.removeItem('mahjong.course'));
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('ol .row').first().click();
  const text = (sel) => page.locator(sel).first().innerText({ timeout: 50 }).catch(() => '');
  const tap2h = async (loc) => { const el = await loc.elementHandle(); await el.click(); await page.waitForTimeout(90); await el.click(); };
  let last = '', same = 0, offerUnderBanner = 0, done = false;
  const tour = {};
  // what the coach said shows what happened (read again just before a Next)
  const seen = (c) => {
    if (/queued 9 went out/.test(c)) tour.premove = true;
    if (/armed group called pon/.test(c)) tour.pon = true;
    if (/cancels it/.test(c)) tour.cancel = true;
    if (/won’t go/.test(c)) tour.refused = true;
    if (/both passed for you/.test(c)) tour.passed = true;
    if (/Thrown at once/.test(c)) tour.thrown = true;
  };
  for (let i = 0; i < 400 && !done; i++) {
    await page.waitForTimeout(300);
    const coach = await text('.coach p');
    seen(coach);
    const st = `${coach}|${await text('h2')}|${await page.locator('.area.you .slot').count()}`;
    if (st === last) same++; else { same = 0; last = st; if (process.env.TRACE) console.log('TRACE', st.slice(0, 90).replace(/\n/g, ' ')); if (process.env.SHOTS) { await page.waitForTimeout(250); await shot(`step-${String(i).padStart(3, '0')}`); } }
    if (same > 25) { fails.push(`the course stalls at: ${st.slice(0, 120)}`); await shot('stall'); break; }
    if ((await page.locator('text=Learn to play').count()) && i > 2) { done = true; break; }
    if (await page.locator('.cutin').count() && await page.locator('button.call').count()) offerUnderBanner++;
    if (await page.locator('.opt:not([disabled])').count()) { await page.locator('.opt').first().click(); continue; }
    if (await page.locator('.overlay button.next').count()) { await page.click('.overlay button.next'); continue; }
    if (await page.locator('button.next').count()) { await page.click('button.next'); continue; }
    if (await page.locator('.coach button', { hasText: 'Next' }).count()) { seen(await text('.coach p')); await page.locator('.coach button', { hasText: 'Next' }).click(); continue; }
    if (/(press|tap) Pass/.test(coach) && await page.locator('button.call.pass').count()) { await page.click('button.call.pass'); continue; }
    // the app tour: it waits for each gesture
    if (/Tap one of your 9s of circles/.test(coach)) { await page.locator('.hand .slot .tile[aria-label="9筒"]').first().click(); tour.tap = true; continue; }
    if (/hold one of your green dragons/i.test(coach)) {
      const dragons = page.locator('.hand .slot .tile[aria-label="發"]');
      const b = await dragons.first().boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down(); await page.waitForTimeout(600); await page.mouse.up();
      await page.waitForTimeout(150);
      await dragons.nth(1).click();
      tour.group = true;
      continue;
    }
    if (/tap 碰 to arm it/.test(coach) && (await page.locator('button.arm').count())) { await page.locator('button.arm').first().click(); tour.arm = true; continue; }
    if (/flick up on the (table|mat)/.test(coach)) {
      const box = await page.locator('.board').boundingBox();
      const x = box.x + box.width / 2, y = box.y + box.height * 0.45;
      await page.mouse.move(x, y); await page.mouse.down();
      for (let k = 1; k <= 4; k++) await page.mouse.move(x, y - 25 * k);
      await page.mouse.up();
      tour.react = true;
      await page.waitForTimeout(1500);
      tour.reply = (await page.locator('.stamp[aria-label="laugh"]').count()) >= 1;
      continue;
    }
    if (/Turn on pass/.test(coach)) { await page.locator('.achip', { hasText: 'pass' }).click(); tour.passChip = true; continue; }
    if (/Turn on auto/.test(coach)) { await page.locator('.achip', { hasText: 'auto' }).click(); tour.autoChip = true; continue; }
    if (/turn on win/i.test(coach)) { await page.locator('.achip', { hasText: 'win' }).click(); tour.winChip = true; continue; }
    if (/drag a tile sideways/.test(coach)) {
      const b = await page.locator('.hand .slot').first().boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
      for (let k = 1; k <= 6; k++) await page.mouse.move(b.x + b.width / 2 + 30 * k, b.y + b.height / 2);
      await page.mouse.up(); tour.drag = true; continue;
    }
    if (/tap ↕ sort/.test(coach)) { await page.locator('.achip.act').click(); tour.sort = true; continue; }
    if (/Tap an empty spot on the table to close it/.test(coach)) {
      const box = await page.locator('.board').boundingBox();
      await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.75); tour.close = true; continue;
    }

    if (await page.locator('button.call:not(.pass):not(.btn)').count()) { await page.locator('button.call:not(.pass):not(.btn)').first().click(); continue; }
    if (await page.locator('button.btn.win').count()) { await page.click('button.btn.win'); continue; }
    if (/Riichi/.test(coach) && (await page.locator('button.btn.rii:not(.armed)').count())) { await page.click('button.btn.rii'); continue; }
    const lit = page.locator('.hand .slot:has(.tile.spot)');
    if (await lit.count()) { await tap2h(lit.first()); continue; }
    // no tile lit (a choice the lesson leaves to you): try the tiles in turn
    const n = await page.locator('.hand .slot').count();
    if (n && same > 2 && coach) await tap2h(page.locator('.hand .slot').nth((same - 3) % n));
  }
  ok('the whole course plays through, lesson after lesson, back to the menu', done);
  ok('all twelve lessons are ticked', (await page.locator('.row.done').count()) === 12, String(await page.locator('.row.done').count()));
  for (const k of ['tap', 'drag', 'sort', 'premove', 'cancel', 'group', 'close', 'refused', 'arm', 'pon', 'react', 'reply', 'passChip', 'passed', 'autoChip', 'thrown', 'winChip'])
    ok(`the app tour: ${k}`, tour[k] === true);
  ok('no call offer appears under the riichi banner', offerUnderBanner === 0, String(offerUnderBanner));
}

if (errors.length) fails.push('pageerrors: ' + errors.slice(0, 3).join(' | '));
console.log(fails.length ? 'FAIL\n - ' + fails.join('\n - ') : 'ALL PASS');
await browser.close();
server.close();
process.exit(fails.length ? 1 : 0);
