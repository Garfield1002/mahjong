import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';

const DIST = '/home/2020royerj/dev/mahjong/client/dist';
const OUT = process.argv[2] || '/home/2020royerj/dev/mahjong/.shots';
const SHELL =
  '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';

const MIME = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

const server = createServer(async (req, res) => {
  let p = new URL(req.url, 'http://x').pathname;
  if (p === '/') p = '/index.html';
  try {
    const body = await readFile(join(DIST, p));
    res.writeHead(200, { 'content-type': MIME[extname(p)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    const body = await readFile(join(DIST, 'index.html'));
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(body);
  }
});

await new Promise((r) => server.listen(0, r));
const port = server.address().port;
const base = `http://localhost:${port}`;

const browser = await chromium.launch({ executablePath: SHELL });

const shots = [
  { name: 'mobile-dark', width: 390, height: 844, scheme: 'dark', path: '/?demo' },
  { name: 'mobile-narrow', width: 360, height: 760, scheme: 'dark', path: '/?demo' },
  { name: 'mobile-light', width: 390, height: 844, scheme: 'light', path: '/?demo' },
  { name: 'tablet-dark', width: 834, height: 1112, scheme: 'dark', path: '/?demo' },
  { name: 'mobile-lobby-dark', width: 390, height: 844, scheme: 'dark', path: '/?demo=lobby' },
  { name: 'mobile-result-dark', width: 390, height: 844, scheme: 'dark', path: '/?demo=result' },
  { name: 'mobile-call-dark', width: 390, height: 844, scheme: 'dark', path: '/?demo=call' },
  { name: 'mobile-blocked-dark', width: 390, height: 844, scheme: 'dark', path: '/?demo=blocked' },
  { name: 'mobile-standings-dark', width: 390, height: 844, scheme: 'dark', path: '/?demo=standings' },
  { name: 'mobile-features-dark', width: 390, height: 844, scheme: 'dark', path: '/?demo=features' },
];

const { mkdir } = await import('node:fs/promises');
await mkdir(OUT, { recursive: true });

for (const s of shots) {
  const ctx = await browser.newContext({
    viewport: { width: s.width, height: s.height },
    deviceScaleFactor: 2,
    colorScheme: s.scheme,
  });
  const page = await ctx.newPage();
  await page.goto(base + s.path, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  const file = join(OUT, `${s.name}.png`);
  await page.screenshot({ path: file });
  console.log('saved', file);
  await ctx.close();
}

await browser.close();
server.close();
console.log('done');
