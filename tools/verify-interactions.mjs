import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';

const DIST = '/home/2020royerj/dev/mahjong/client/dist';
const SHELL =
  '/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };

const server = createServer(async (req, res) => {
  let p = new URL(req.url, 'http://x').pathname;
  if (p === '/') p = '/index.html';
  try {
    const body = await readFile(join(DIST, p));
    res.writeHead(200, { 'content-type': MIME[extname(p)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(await readFile(join(DIST, 'index.html')));
  }
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;

const browser = await chromium.launch({ executablePath: SHELL });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
await page.goto(`${base}/?demo`, { waitUntil: 'networkidle' });
await page.waitForTimeout(300);

const order = () => page.$$eval('.hand [data-tid]', (els) => els.map((e) => e.dataset.tid));
const before = await order();

// drag tile index 0 to the position of tile index 4
const boxes = await page.$$eval('.hand [data-tid]', (els) => els.map((e) => {
  const r = e.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}));
await page.mouse.move(boxes[0].x, boxes[0].y);
await page.mouse.down();
for (let i = 1; i <= 8; i++) {
  await page.mouse.move(boxes[0].x + ((boxes[4].x - boxes[0].x) * i) / 8, boxes[0].y);
  await page.waitForTimeout(15);
}
await page.mouse.up();
await page.waitForTimeout(150);

const after = await order();
const changed = JSON.stringify(before) !== JSON.stringify(after);
const sameSet = JSON.stringify([...before].sort()) === JSON.stringify([...after].sort());

console.log('before:', before.join(','));
console.log('after: ', after.join(','));
console.log('order changed:', changed, '| same tiles:', sameSet);

await browser.close();
server.close();
process.exit(changed && sameSet ? 0 : 1);
