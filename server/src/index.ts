/**
 * Mahjong server: one Node process serving the static client over HTTP and the
 * authoritative game over WebSocket. In-memory tables (SQLite persistence is a
 * later milestone). Pause-on-disconnect; reconnect by token.
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMsg, Action } from '@mahjong/shared';
import { WS_PATH } from '@mahjong/shared';
import { Table } from './table.js';
import { Store } from './persist.js';

let store: Store | null = null;

// claim-window timers: auto-pass players who don't respond, so a slow/idle
// seat never stalls the table. Generous default for a casual friends game.
const CLAIM_MS = Number(process.env.CLAIM_MS ?? 8000);
const claimTimers = new Map<string, ReturnType<typeof setTimeout>>();

// hand-result pause: after a hand ends, hold on the result until all connected
// players signal 'next' (or a fallback timeout), so everyone sees the breakdown.
const HAND_END_MS = Number(process.env.HAND_END_MS ?? 7000);
const handEndTimers = new Map<string, ReturnType<typeof setTimeout>>();
const readyNext = new Map<string, Set<number>>();

function doAdvance(t: Table): void {
  const prev = handEndTimers.get(t.id);
  if (prev) clearTimeout(prev);
  handEndTimers.delete(t.id);
  readyNext.delete(t.id);
  if (!t.engine || t.engine.getState().phase !== 'hand_end') return;
  t.advanceHand();
  store?.save(t);
  t.broadcastViews();
  t.broadcastEvents();
  scheduleClaimTimer(t);
  driveBots(t); // a bot dealer should open the new hand
}

function scheduleHandAdvance(t: Table): void {
  if (handEndTimers.has(t.id)) return;
  readyNext.set(t.id, new Set(t.botSeats())); // bots are always ready to advance
  // with a human at the table, wait for their Next tap (the result screen stays);
  // only a bot-only table auto-advances so it never stalls
  const hasHuman = t.seats.some((s) => s && !s.isBot && s.connected);
  if (!hasHuman) handEndTimers.set(t.id, setTimeout(() => doAdvance(t), HAND_END_MS));
}

function scheduleClaimTimer(t: Table): void {
  const prev = claimTimers.get(t.id);
  if (prev) clearTimeout(prev);
  claimTimers.delete(t.id);
  const eng = t.engine;
  if (!eng || eng.getState().phase !== 'playing' || eng.getState().hand.sub !== 'claim') return;
  claimTimers.set(
    t.id,
    setTimeout(() => {
      claimTimers.delete(t.id);
      if (!t.engine || t.engine.getState().hand.sub !== 'claim') return;
      t.autoPassClaims();
      store?.save(t);
      t.broadcastViews();
      t.broadcastEvents();
      scheduleClaimTimer(t); // a resolved call may open a new claim window
      driveBots(t); // resolution may hand the turn to a bot
    }, CLAIM_MS),
  );
}

// ---- random-play bots (for testing with fewer than 4 humans) ----
const BOT_MIN_MS = Number(process.env.BOT_MIN_MS ?? 600);
const BOT_JITTER_MS = Number(process.env.BOT_JITTER_MS ?? 500);
const botScheduled = new Set<string>(); // `${tableId}:${seat}` currently pending

const rnd = (n: number) => Math.floor(Math.random() * n);

/** Choose a move from a seat's legal actions: win when able, mostly pass calls,
 * otherwise a plain random discard (no riichi-lock / kan / abort, to stay robust). */
function pickBotAction(legal: Action[]): Action | null {
  if (legal.length === 0) return null;
  const win = legal.find((a) => a.type === 'tsumo' || a.type === 'ron');
  if (win) return win;
  const pass = legal.find((a) => a.type === 'pass');
  if (pass) {
    const calls = legal.filter(
      (a) => a.type === 'pon' || a.type === 'chi' || a.type === 'daiminkan',
    );
    return calls.length > 0 && Math.random() < 0.2 ? calls[rnd(calls.length)]! : pass;
  }
  const discards = legal.filter((a) => a.type === 'discard');
  if (discards.length > 0) {
    const d = discards[rnd(discards.length)]! as Extract<Action, { type: 'discard' }>;
    return { type: 'discard', seat: d.seat, tileId: d.tileId }; // drop any riichi flag
  }
  return legal[rnd(legal.length)]!;
}

/** Schedule a move for every bot that currently has a pending decision. */
function driveBots(t: Table): void {
  const eng = t.engine;
  if (!eng || eng.getState().phase !== 'playing') return;
  for (const seat of t.botSeats()) {
    const key = `${t.id}:${seat}`;
    if (botScheduled.has(key)) continue;
    if (eng.legalActions(seat).length === 0) continue;
    botScheduled.add(key);
    setTimeout(() => {
      botScheduled.delete(key);
      if (!t.engine || t.engine.getState().phase !== 'playing') return;
      const legal = t.engine.legalActions(seat);
      const action = pickBotAction(legal);
      if (!action) return;
      let err = t.applyAction(seat, action);
      if (err) {
        // never let a bad pick hang the table: fall back to the safest legal move
        const safe = legal.find((a) => a.type === 'pass') ?? legal.find((a) => a.type === 'discard');
        err = safe ? t.applyAction(seat, safe) : err;
      }
      if (err) { driveBots(t); return; } // pathological; keep other seats moving
      store?.save(t);
      t.broadcastViews();
      t.broadcastEvents();
      if (t.engine.getState().phase === 'hand_end') scheduleHandAdvance(t);
      else {
        scheduleClaimTimer(t);
        driveBots(t);
      }
    }, BOT_MIN_MS + rnd(BOT_JITTER_MS));
  }
}

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 8787);
const CLIENT_DIR = process.env.CLIENT_DIR ?? resolve(here, '../../client/dist');

export const tables = new Map<string, Table>();

function getOrCreateTable(id: string): Table {
  let t = tables.get(id);
  if (!t) {
    t = new Table(id);
    tables.set(id, t);
  }
  return t;
}

// ---- per-connection context ----
interface Ctx {
  tableId: string;
  seat: number;
  token: string;
}
const ctxOf = new WeakMap<WebSocket, Ctx>();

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
};

async function serveStatic(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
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
    res.writeHead(200, { 'content-type': MIME[extname(filePath)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    // SPA fallback
    try {
      const body = await readFile(join(CLIENT_DIR, 'index.html'));
      res.writeHead(200, { 'content-type': MIME['.html']! });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('client not built — run `npm run build:client`');
    }
  }
}

function send(ws: WebSocket, msg: object): void {
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    /* ignore */
  }
}

/** Attach the game WebSocket server onto an http server. */
export function attachGameServer(server: ReturnType<typeof createServer>): WebSocketServer {
  const wss = new WebSocketServer({ server, path: WS_PATH });
  wss.on('connection', onConnection);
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

function onConnection(ws: WebSocket): void {
  ws.on('message', (data) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(data.toString()) as ClientMsg;
    } catch {
      send(ws, { t: 'error', msg: 'bad json' });
      return;
    }
    handle(ws, msg);
  });

  ws.on('close', () => {
    const ctx = ctxOf.get(ws);
    if (!ctx) return;
    const t = tables.get(ctx.tableId);
    if (!t) return;
    t.disconnect(ws);
    t.broadcastLobby();
  });

  ws.on('error', () => {
    /* handled on close */
  });
}

function handle(ws: WebSocket, msg: ClientMsg): void {
  switch (msg.t) {
    case 'ping':
      send(ws, { t: 'pong' });
      return;

    case 'join': {
      if (!msg.table) {
        send(ws, { t: 'error', msg: 'missing table id' });
        return;
      }
      const t = getOrCreateTable(msg.table);
      const res = t.join(msg.name, ws, msg.token);
      if (!res) {
        send(ws, { t: 'error', msg: 'table is full' });
        return;
      }
      ctxOf.set(ws, { tableId: t.id, seat: res.seat, token: res.token });
      send(ws, { t: 'joined', seat: res.seat, token: res.token, table: t.id });
      store?.save(t);
      t.broadcastLobby();
      // if the game is already running (reconnect), send the current view
      if (t.started && t.engine) {
        t.send(res.seat, { t: 'view', view: t.engine.publicView(res.seat, t.names()) });
      }
      return;
    }

    case 'start': {
      const ctx = ctxOf.get(ws);
      if (!ctx) return;
      const t = tables.get(ctx.tableId);
      if (!t) return;
      if (!t.canStart(ctx.token)) {
        send(ws, { t: 'error', msg: 'cannot start (need 4 connected players; host only)' });
        return;
      }
      t.start();
      store?.save(t);
      t.broadcastLobby();
      t.broadcastViews();
      scheduleClaimTimer(t);
      driveBots(t); // a bot dealer opens the game
      return;
    }

    case 'addbot': {
      const ctx = ctxOf.get(ws);
      if (!ctx) return;
      const t = tables.get(ctx.tableId);
      if (!t) return;
      if (!t.isHost(ctx.token) || t.started) {
        send(ws, { t: 'error', msg: 'only the host can add bots, before start' });
        return;
      }
      if (t.addBot() === null) {
        send(ws, { t: 'error', msg: 'table is full' });
        return;
      }
      store?.save(t);
      t.broadcastLobby();
      return;
    }

    case 'rules': {
      const ctx = ctxOf.get(ws);
      if (!ctx) return;
      const t = tables.get(ctx.tableId);
      if (!t) return;
      if (!t.isHost(ctx.token) || t.started) {
        send(ws, { t: 'error', msg: 'only the host can change rules, before start' });
        return;
      }
      t.rules = { ...t.rules, ...msg.rules };
      store?.save(t);
      t.broadcastLobby();
      return;
    }

    case 'action': {
      const ctx = ctxOf.get(ws);
      if (!ctx) return;
      const t = tables.get(ctx.tableId);
      if (!t) return;
      const err = t.applyAction(ctx.seat, msg.action);
      if (err) {
        send(ws, { t: 'error', msg: err });
        return;
      }
      store?.save(t);
      t.broadcastViews();
      t.broadcastEvents();
      if (t.engine?.getState().phase === 'hand_end') scheduleHandAdvance(t);
      else scheduleClaimTimer(t);
      driveBots(t); // the human's move may hand the turn to a bot
      return;
    }

    case 'next': {
      const ctx = ctxOf.get(ws);
      if (!ctx) return;
      const t = tables.get(ctx.tableId);
      if (!t || t.engine?.getState().phase !== 'hand_end') return;
      const ready = readyNext.get(t.id) ?? new Set<number>();
      ready.add(ctx.seat);
      readyNext.set(t.id, ready);
      // advance once every connected player is ready
      const connected = t.lobby().players.filter((p) => p.connected).map((p) => p.seat);
      if (connected.every((s) => ready.has(s))) doAdvance(t);
      return;
    }
  }
}

/** Start listening (used when run directly, not under test). */
export function start(port = PORT) {
  // enable durable snapshots and restore any in-progress games
  store = new Store(process.env.DATA_DIR ?? resolve(here, '../.data'));
  for (const t of store.loadAll()) {
    tables.set(t.id, t);
    console.log(`restored table ${t.id} (${t.started ? 'in progress' : 'lobby'})`);
  }
  const { server } = createGameServer();
  server.listen(port, () => {
    console.log(`mahjong server on http://localhost:${port}  (ws ${WS_PATH})`);
    console.log(`serving client from ${CLIENT_DIR}`);
  });
  return server;
}

// run only when executed directly (not when imported by tests)
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  start();
}
