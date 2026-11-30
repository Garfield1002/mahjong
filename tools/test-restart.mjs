// Deploy/restart flow, end to end: a player mid-game sees "Table closed" when
// the server gets SIGTERM, and "Back to the table" reopens the same link as a
// lobby with their name and seat once the server is back.
// Run: npm run build:client && npx tsx tools/test-restart.mjs
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';

const PORT = 8000 + Math.floor(Math.random() * 900);
const SHELL = '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const OUT = process.argv[2];
const checks = [];
const ok = (name, cond, extra = '') => { checks.push(!!cond); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`); };

function startServer() {
  const p = spawn(process.execPath, ['--import', 'tsx', 'server/src/index.ts'], { env: { ...process.env, PORT: String(PORT), CLIENT_DIR: 'client/dist', BOT_MIN_MS: '200' }, stdio: 'pipe' });
  return new Promise((r) => p.stdout.on('data', (d) => String(d).includes('mahjong server on') && r(p)));
}

let srv = await startServer();
const browser = await chromium.launch({ executablePath: SHELL });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await page.addInitScript(() => localStorage.setItem('mahjong.name', 'Jack'));
await page.goto(`http://localhost:${PORT}/#restart${Math.random().toString(36).slice(2, 6)}`);
await page.fill('input', 'Jack');
await page.click('button.primary');
for (let i = 0; i < 3; i++) { await page.waitForSelector('.addbot'); await page.click('.addbot'); await page.waitForTimeout(80); }
await page.click('button.big');
await page.waitForSelector('.hand .slot');
ok('game running before restart', await page.locator('.hand .slot').count() > 0);

srv.kill('SIGTERM');
await page.waitForTimeout(800);
const txt = await page.locator('body').innerText();
ok('player sees "Table closed" after SIGTERM', /Table closed/.test(txt));
ok('no frozen table behind it', (await page.locator('.hand .slot').count()) === 0);
if (OUT) await page.screenshot({ path: `${OUT}/closed.png` });

srv = await startServer();
await page.click('text=Back to the table');
await page.waitForFunction(() => /Jack/.test(document.querySelector('.seats')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => {});
const lob = await page.locator('body').innerText();
if (process.env.DEBUG) console.log(JSON.stringify(lob));
ok('"Back to the table" lands in a fresh lobby', /SEATED/i.test(lob) && /Jack/.test(lob) && !/Bot|In progress/.test(lob));
ok('seat and host are kept', (await page.locator('.seats li.me').count()) === 1 && /host/.test(lob));
if (OUT) await page.screenshot({ path: `${OUT}/rejoined.png` });

await browser.close();
srv.kill('SIGTERM');
const failed = checks.filter((c) => !c).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
