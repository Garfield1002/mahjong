/**
 * Mahjong server: one Node process serving the static client over HTTP and the
 * authoritative game (game.ts) over WebSocket. Tables live in memory; snapshots
 * to disk only when DATA_DIR is set. Reconnect by token.
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, extname, normalize, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { WS_PATH, LIMITS } from '@mahjong/shared';
import { toMjaiLog } from '@mahjong/engine';
import { configure, connect, rearm, sweepTables, tables } from './game.js';
import { Store } from './persist.js';

export * from './game.js';

const HEARTBEAT_MS = Number(process.env.HEARTBEAT_MS ?? 15_000);
const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 8787);
const CLIENT_DIR = process.env.CLIENT_DIR ?? resolve(here, '../../client/dist');
/** build id of the client bundle we serve (written by the client build) */
const BUILD = (() => {
  try {
    return readFileSync(join(CLIENT_DIR, 'version.txt'), 'utf8').trim();
  } catch {
    return '';
  }
})();

// ---- static file serving ----
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

/**
 * How long browsers may keep a file: hashed bundles forever, art for a week,
 * the page itself and version.txt never (so a deploy is picked up at once).
 */
function cacheControl(rel: string): string {
  if (rel.startsWith('/assets/')) return 'public, max-age=31536000, immutable';
  if (/^\/(tiles|fonts|art)\//.test(rel)) return 'public, max-age=604800';
  return 'no-cache';
}
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.svg', '.json', '.txt']);
/** gzipped bodies, computed once per file (the client dir doesn't change while we run) */
const gzCache = new Map<string, Buffer>();

async function serveStatic(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  // a finished game as an mjai log (JSON lines). Only once the game is over:
  // the log shows every hand, so mid-game it would leak hidden tiles.
  const logMatch = /^\/log\/([a-z0-9]{3,24})\.mjai\.jsonl$/.exec(url.pathname);
  if (logMatch) {
    const t = tables.get(logMatch[1]!);
    if (!t?.engine || t.engine.getState().phase !== 'game_end') {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('no finished game here');
      return;
    }
    const events = toMjaiLog(t.seed, t.rules, t.actionLog, t.names());
    res.writeHead(200, {
      'content-type': 'application/x-ndjson; charset=utf-8',
      'content-disposition': `attachment; filename="riichi-${t.id}.mjai.jsonl"`,
      'cache-control': 'no-cache',
    });
    res.end(events.map((e) => JSON.stringify(e)).join('\n') + '\n');
    return;
  }
  // the same finished game as its own record — (seed, rules, actions, names) —
  // for the in-app replay viewer, which rebuilds every move with the engine
  const recMatch = /^\/log\/([a-z0-9]{3,24})\.json$/.exec(url.pathname);
  if (recMatch) {
    const t = tables.get(recMatch[1]!);
    if (!t?.engine || t.engine.getState().phase !== 'game_end') {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('no finished game here');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' });
    res.end(JSON.stringify(t.record()));
    return;
  }
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, tables: tables.size }));
    return;
  }
  let rel = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.(\/|\\|$))+/, '');
  if (rel === '/' || rel === '') rel = '/index.html';
  const filePath = join(CLIENT_DIR, rel);
  try {
    const s = await stat(filePath);
    if (s.isDirectory()) throw new Error('dir');
    const body = await readFile(filePath);
    const ext = extname(filePath);
    const headers: Record<string, string> = {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'cache-control': cacheControl(rel),
      vary: 'accept-encoding',
    };
    if (COMPRESSIBLE.has(ext) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
      let gz = gzCache.get(filePath);
      if (!gz) gzCache.set(filePath, (gz = gzipSync(body)));
      headers['content-encoding'] = 'gzip';
      res.writeHead(200, headers);
      res.end(gz);
      return;
    }
    res.writeHead(200, headers);
    res.end(body);
  } catch {
    // a missing hashed bundle is a real 404 (a stale page asking for an old
    // chunk must fail loudly, not get index.html as JavaScript)
    if (rel.startsWith('/assets/')) {
      res.writeHead(404, { 'content-type': 'text/plain', 'cache-control': 'no-cache' });
      res.end('not found');
      return;
    }
    // SPA fallback
    try {
      const body = await readFile(join(CLIENT_DIR, 'index.html'));
      res.writeHead(200, { 'content-type': MIME['.html']!, 'cache-control': 'no-cache' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('client not built — run `npm run build:client`');
    }
  }
}

/** Attach the game WebSocket server onto an http server. */
export function attachGameServer(server: ReturnType<typeof createServer>): WebSocketServer {
  // small frames only: one oversized message could otherwise exhaust memory
  const wss = new WebSocketServer({ server, path: WS_PATH, maxPayload: LIMITS.maxPayload });
  wss.on('connection', onConnection);
  // heartbeat: a phone that sleeps without closing its socket still counts as
  // connected; a missed pong ends the connection so the table can move on
  const alive = new WeakMap<WebSocket, boolean>();
  wss.on('connection', (ws) => {
    alive.set(ws, true);
    ws.on('pong', () => alive.set(ws, true));
  });
  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (alive.get(ws) === false) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      try {
        ws.ping();
      } catch {
        /* closing */
      }
    }
    sweepTables();
  }, HEARTBEAT_MS);
  beat.unref();
  wss.on('close', () => clearInterval(beat));
  return wss;
}

/** Build the full server (static + ws) without listening. */
export function createGameServer() {
  const server = createServer((req, res) => {
    serveStatic(req, res).catch(() => {
      res.writeHead(500);
      res.end('server error');
    });
  });
  const wss = attachGameServer(server);
  return { server, wss, tables };
}

function onConnection(ws: WebSocket, req?: IncomingMessage): void {
  // the client's address, only where the proxy vouches for it (Fly sets Fly-Client-IP)
  const ip = req?.headers['fly-client-ip'];
  const c = connect(ws, typeof ip === 'string' && ip ? { ip } : {});
  ws.on('message', (data) => c.message(data.toString()));
  ws.on('close', () => c.closed());
  ws.on('error', () => {
    /* handled on close */
  });
}

/** Tell every connected player the server is going down, then exit. */
function shutdown(wss: WebSocketServer, signal: string): void {
  console.log(`${signal}: closing ${tables.size} table(s)`);
  for (const ws of wss.clients) ws.send(JSON.stringify({ t: 'closed', reason: 'update' }), () => {});
  setTimeout(() => process.exit(0), 300).unref();
}

export function start(port = PORT) {
  configure({ build: BUILD });
  // snapshots are opt-in
  let store: Store | null = null;
  if (process.env.DATA_DIR) {
    store = new Store(process.env.DATA_DIR);
    configure({ store });
    for (const t of store.loadAll()) {
      tables.set(t.id, t);
      rearm(t);
      console.log(`restored table ${t.id} (${t.started ? 'in progress' : 'lobby'})`);
    }
  }
  process.on('uncaughtException', (e) => console.error('uncaught', e));
  process.on('unhandledRejection', (e) => console.error('unhandled rejection', e));
  const { server, wss } = createGameServer();
  for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => shutdown(wss, sig));
  server.listen(port, () => {
    console.log(`mahjong server on http://localhost:${port}  (ws ${WS_PATH})${BUILD ? `  build ${BUILD}` : ''}`);
    console.log(`serving client from ${CLIENT_DIR}${store ? `; snapshots in ${store.dir}` : ''}`);
  });
  return server;
}

// run only when executed directly (not when imported by tests)
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  start();
}
