// Render the link-preview image (Open Graph, 1200x630) and the app icons from
// the game's own fonts and tile art, in its ink & paper style.
//   node tools/og-image.mjs   -> client/public/og.png and the icons (`icons`: only those)
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';

const PUB = new URL('../client/public/', import.meta.url).pathname;
const SHELL = '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const MIME = { '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.html': 'text/html' };

const tiles = ['m1', 'm2', 'm3', 'p5r', 'p5', 'p5', 's7', 's8', 's9', 'z1', 'z1', 'z1', 'z7', 'z7'];
const seal = (size, text) => `
  <div class="seal" style="width:${size}px;height:${size}px;font-size:${size * 0.4}px">
    <span>${text[0]}</span><span>${text[1]}</span>
  </div>`;
const css = `
  @font-face { font-family: Brush; src: url(/fonts/brush.woff2); }
  @font-face { font-family: Mincho; src: url(/fonts/mincho-800.woff2); font-weight: 800; }
  @font-face { font-family: Mincho; src: url(/fonts/mincho-600.woff2); font-weight: 600; }
  * { margin: 0; box-sizing: border-box; }
  body { background: #f4ecdc; }
  .seal { background: #d9472b; color: #fff6ea; border-radius: 10%; display: grid; place-items: center;
    align-content: center; font-family: Brush; line-height: 1.02; transform: rotate(-4deg);
    box-shadow: inset 0 0 0 0.06em #fff6ea55; }
`;
const og = `<!doctype html><meta charset="utf-8"><style>${css}
  .card { width: 1200px; height: 630px; position: relative; overflow: hidden; background: #f4ecdc; font-family: Mincho, serif; color: #1f1b16; }
  .mat { position: absolute; left: 880px; top: 60px; width: 520px; height: 380px; border-radius: 28px; background: #24564a url(/art/cloth.svg) 0 0 / 400px 400px;
    box-shadow: inset 0 0 0 6px #120c08, 0 24px 60px #3b2a1440; transform: rotate(3deg); }
  .hand { position: absolute; left: 70px; bottom: 70px; display: flex; gap: 5px; }
  .hand img { width: 68px; height: 91px; border-radius: 6px; box-shadow: 0 4px 0 #c9bd9c, 0 10px 18px #0003; }
  .hand img.gap { margin-left: 16px; }
  .title { position: absolute; left: 70px; top: 70px; display: flex; align-items: center; gap: 34px; }
  h1 { font-size: 128px; font-weight: 800; letter-spacing: -1px; line-height: 1; }
  p { position: absolute; left: 76px; top: 250px; font-size: 34px; font-weight: 600; color: #6b6151; letter-spacing: 0.5px; }
  .tag { position: absolute; left: 76px; top: 306px; font-size: 26px; font-weight: 600; color: #a8331a; letter-spacing: 3px; text-transform: uppercase; }
</style>
<div class="card">
  <div class="mat"></div>
  <div class="title">${seal(150, '麻雀')}<h1>Riichi</h1></div>
  <p>Mahjong for four, on one link.</p>
  <div class="tag">Tenhou rules · no install · no account</div>
  <div class="hand">${tiles.map((t, i) => `<img ${i === 13 ? 'class="gap"' : ''} src="/tiles/${t}.png">`).join('')}</div>
</div>`;
/** round: its own rounded corners; else full-bleed, for a system that cuts its own shape (`fill`: how much the seal takes) */
const icon = (size, round, fill = 0.78) => `<!doctype html><meta charset="utf-8"><style>${css} .wrap{width:${size}px;height:${size}px;display:grid;place-items:center;background:#f4ecdc;border-radius:${round ? size * 0.18 : 0}px} ${round ? 'body{background:transparent}' : ''}</style>
  <div class="wrap">${seal(size * fill, '麻雀')}</div>`;

const icons = [['icon-192.png', 192, true], ['icon-512.png', 512, true], ['icon-maskable.png', 512, false, 0.56], ['apple-touch-icon.png', 180, false]];
const pages = { '/og.html': og, ...Object.fromEntries(icons.map(([f, ...a]) => [`/${f}.html`, icon(...a)])) };
const server = createServer(async (req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (pages[p]) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(pages[p]); }
  try { const b = await readFile(join(PUB, p)); res.writeHead(200, { 'content-type': MIME[extname(p)] ?? 'application/octet-stream' }); res.end(b); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;
const browser = await chromium.launch({ executablePath: SHELL });
// `icons` as arguments: leave the preview image alone
const shots = [['/og.html', 'og.png', 1200, 630], ...icons.map(([f, n]) => [`/${f}.html`, f, n, n])].filter(([p]) => p !== '/og.html' || !process.argv.includes('icons'));
for (const [path, out, w, h] of shots) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.goto(base + path, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(PUB, out), omitBackground: out !== 'og.png' });
  await page.close();
}
await browser.close();
server.close();
console.log(`wrote ${shots.map((x) => x[1]).join(', ')} in client/public`);
