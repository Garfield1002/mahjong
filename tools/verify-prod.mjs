// Production-stack smoke: load the SERVED client, join a table, confirm the
// lobby renders (client <-> server over WebSocket through the deploy entrypoint).
import { chromium } from 'playwright-core';

const BASE = process.argv[2] || 'http://localhost:8911';
const OUT = process.argv[3] || '/home/2020royerj/dev/mahjong/.shots/prod-lobby.png';
const SHELL =
  '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';

const browser = await chromium.launch({ executablePath: SHELL });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' });

const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));

await page.goto(`${BASE}/#smoke-table`, { waitUntil: 'networkidle' });
// name gate -> type name -> Join
await page.fill('input[placeholder="Your name"]', 'Smoke');
await page.click('button:has-text("Join")');
// lobby should appear with the share link + the player seated
await page.waitForSelector('text=Riichi table', { timeout: 8000 });
await page.waitForSelector('text=Smoke', { timeout: 8000 });
await page.waitForTimeout(300);
await page.screenshot({ path: OUT });

const hasShare = await page.locator('input[readonly]').first().inputValue();
const lobbyOk = (await page.locator('text=Riichi table').count()) > 0;

console.log('served client loaded + joined over WS:', lobbyOk);
console.log('share link:', hasShare);
console.log('console errors:', errors.length ? errors.join(' | ') : 'none');

await browser.close();
process.exit(lobbyOk && errors.length === 0 ? 0 : 1);
