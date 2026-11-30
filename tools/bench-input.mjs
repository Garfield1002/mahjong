// Input-latency benchmark: real game vs bots at 4x CPU throttle; Event Timing
// durations for taps/drags, with CSS ablations. Usage:
//   npm run build:client && CLIENT_DIR=client/dist npx tsx tools/bench-input.mjs none,noholo
// Measure input responsiveness (Event Timing: input delay + processing + paint)
// in a real game, 4x CPU throttle, with optional ablations via injected CSS.
import { chromium, firefox } from 'playwright-core';
import { createGameServer } from '../server/src/index.ts';
process.env.BOT_MIN_MS = '400'; process.env.BOT_JITTER_MS = '200'; process.env.CLAIM_MS = '3000'; process.env.HAND_END_MS = '99999';
const { server } = createGameServer();
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;
// BROWSER=firefox uses Playwright's Firefox (no CPU throttling there: compare runs relatively)
const FF = process.env.BROWSER === 'firefox';
const browser = FF ? await firefox.launch() : await chromium.launch({ executablePath: '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell' });
const ABL = {
  none: '',
  noholo: '.tile.holo::before,.tile.holo::after{display:none!important}',
  noanim: '*,*::before,*::after{animation:none!important;transition:none!important}',
  nograin: 'body::before,.paper::before,.handbar::after,.board::before{display:none!important}',
  nobody: 'body::before{display:none!important}',
  notray: '.handbar::after{display:none!important}',
  noboard: '.board::before{display:none!important}',
  noblend: '.tile.holo::before,.tile.holo::after{mix-blend-mode:normal!important}',
};
async function run(name) {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 851 }, deviceScaleFactor: 2.75, hasTouch: true, ...(FF ? {} : { isMobile: true }) });
  const page = await ctx.newPage();
  const cdp = FF ? null : await ctx.newCDPSession(page);
  await page.addInitScript((css) => {
    localStorage.setItem('mahjong.name', 'Jack');
    window.__ev = [];
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (['pointerdown', 'pointerup', 'pointermove', 'click'].includes(e.name)) window.__ev.push({ n: e.name, d: e.duration, delay: e.processingStart - e.startTime, proc: e.processingEnd - e.processingStart }); }).observe({ type: 'event', durationThreshold: 16, buffered: true });
    window.__lt = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt += e.duration; }).observe({ type: 'longtask', buffered: true });
    if (css) document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); });
  }, ABL[name]);
  await page.goto(`${base}/#p${Math.random().toString(36).slice(2, 6)}`, { waitUntil: 'networkidle' });
  await page.fill('input', 'Jack'); await page.click('button.primary');
  for (let i = 0; i < 3; i++) { await page.waitForSelector('.addbot'); await page.click('.addbot'); await page.waitForTimeout(80); }
  await page.click('button.big'); await page.waitForTimeout(1500);
  await page.locator('.achip', { hasText: 'pass' }).click();
  if (cdp) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.evaluate(() => { window.__ev = []; window.__lt = 0; });
  const t0 = Date.now();
  let taps = 0, drags = 0;
  while (Date.now() - t0 < 25000) {
    if (await page.locator('button.next').count()) { await page.locator('button.next').click().catch(() => {}); continue; }
    const slots = page.locator('.hand .slot');
    const n = await slots.count();
    if (!n) { await page.waitForTimeout(200); continue; }
    const b = await slots.nth(Math.floor(Math.random() * n)).boundingBox().catch(() => null);
    if (!b) continue;
    const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    if (Math.random() < 0.5) { await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.up(); taps++; }
    else { await page.mouse.move(cx, cy); await page.mouse.down(); for (let s = 1; s <= 10; s++) await page.mouse.move(cx + s * 6, cy); await page.mouse.up(); drags++; }
    await page.waitForTimeout(250);
  }
  const r = await page.evaluate(() => ({ ev: window.__ev, lt: window.__lt }));
  const d = r.ev.map((e) => e.d).sort((a, b) => a - b);
  const p = (q) => d.length ? d[Math.min(d.length - 1, Math.floor(q * d.length))].toFixed(0) : '-';
  const by = {}; for (const e of r.ev) { by[e.n] ??= []; by[e.n].push(e.proc); }
  const proc = Object.fromEntries(Object.entries(by).map(([k, v]) => [k, (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1)]));
  console.log(`${name.padEnd(8)} taps ${taps} drags ${drags} | slow events ${d.length} | dur p50 ${p(0.5)} p90 ${p(0.9)} max ${p(1)} ms | avg handler ms ${JSON.stringify(proc)} | longtask total ${r.lt.toFixed(0)} ms`);
  await ctx.close();
}
for (const n of (process.argv[2] ?? 'none,noholo,noanim,nograin').split(',')) await run(n);
await browser.close(); server.close(); process.exit(0);
