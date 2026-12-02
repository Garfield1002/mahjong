/**
 * Mahjong server: one Node process serving the static client over HTTP and the
 * authoritative game over WebSocket. Tables live in memory; snapshots to disk
 * only when DATA_DIR is set (on Fly the disk resets, so deploys end games — we
 * tell players instead). Reconnect by token.
 *
 * Every frame is untrusted: parsed by validate.ts, handled inside try/catch,
 * and actions are matched against the engine's legal list before applying.
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, extname, normalize, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMsg, Action, ServerMsg, GameEvent } from '@mahjong/shared';
import { WS_PATH, LIMITS } from '@mahjong/shared';
import { chooseBotAction, toMjaiLog } from '@mahjong/engine';
import { Table } from './table.js';
import { Store } from './persist.js';
import { parseClientMsg } from './validate.js';
import { botStamps, type BotStamp } from './botreact.js';

let store: Store | null = null;

// ---- table flow ----
// Every state change goes through afterChange(): save, broadcast, then arm
// whatever the new state needs — the result screen, the turn clock, the bots.

// the result screen: it waits for every connected human's Next, but never
// longer than RESULT_MS (an absent player can't hold the table). A table of
// bots only moves on after HAND_END_MS.
const HAND_END_MS = Number(process.env.HAND_END_MS ?? 7000);
const RESULT_MS = Number(process.env.RESULT_MS ?? 30_000);
const handEndTimers = new Map<string, ReturnType<typeof setTimeout>>();
const readyNext = new Map<string, Set<number>>();

// the turn clock (Mahjong Soul style): each decision has CLOCK_BASE_MS free,
// then eats into a per-hand bank of CLOCK_BANK_MS. When both run out the server
// plays a safe move (discard the drawn tile / pass a call). After AWAY_AFTER
// timeouts in a row, or AWAY_DISCONNECT_MS disconnected, a bot plays the seat
// until its player comes back.
const CLOCK_BASE_MS = Number(process.env.CLOCK_BASE_MS ?? 5000);
const CLOCK_BANK_MS = Number(process.env.CLOCK_BANK_MS ?? 20_000);
/** a table's clock: the host can pick "relaxed" (3x) for a teaching game, or "off" */
const clockMul = (t: Table) => (t.clockPreset === 'relaxed' ? 3 : 1);
// "off" shows no clock and never hurries anyone, but one idle seat must not
// hold a table hostage: past OFF_CAP_MS on one decision the safe move is played
// (and, as ever, three in a row hand the seat to the bot); a result screen
// moves on after OFF_RESULT_MS
const OFF_CAP_MS = Number(process.env.OFF_CAP_MS ?? 90_000);
const OFF_RESULT_MS = Number(process.env.OFF_RESULT_MS ?? 120_000);
const baseMs = (t: Table) => (t.clockPreset === 'off' ? OFF_CAP_MS : CLOCK_BASE_MS * clockMul(t));
const bankMs = (t: Table) => (t.clockPreset === 'off' ? 0 : CLOCK_BANK_MS * clockMul(t));
const AWAY_AFTER = Number(process.env.AWAY_AFTER ?? 3);
const AWAY_DISCONNECT_MS = Number(process.env.AWAY_DISCONNECT_MS ?? 60_000);
const clockTimers = new Map<string, ReturnType<typeof setTimeout>>();

function afterChange(t: Table): void {
  store?.save(t);
  const events = t.lastEvents;
  t.broadcastEvents();
  t.flushReacts();
  const phase = t.engine?.getState().phase;
  if (phase === 'hand_end' || phase === 'game_end') t.recordHand();
  botsReact(t, events);
  if (phase === 'hand_end') {
    t.syncClock(Date.now(), baseMs(t)); // close out the clocks of the finished hand
    scheduleHandAdvance(t);
  } else {
    driveBots(t);
    scheduleClock(t);
  }
  t.broadcastViews(); // last: views carry the clocks just set
}

function doAdvance(t: Table): void {
  const prev = handEndTimers.get(t.id);
  if (prev) clearTimeout(prev);
  handEndTimers.delete(t.id);
  readyNext.delete(t.id);
  if (!t.engine || t.engine.getState().phase !== 'hand_end') return;
  t.advanceHand();
  t.newHandClocks(bankMs(t));
  afterChange(t);
}

/** is the result screen armed (Next can complete)? for tests */
export const handEndArmed = (t: Table): boolean => readyNext.has(t.id);

/** advance once every human who is here (connected, not away) has pressed Next */
function checkAdvance(t: Table): void {
  if (t.engine?.getState().phase !== 'hand_end' || !readyNext.has(t.id)) return;
  const ready = readyNext.get(t.id)!;
  const waiting = t.seats.some((s, i) => s && !s.isBot && s.connected && !t.away[i] && !ready.has(i));
  if (!waiting) doAdvance(t);
}

function scheduleHandAdvance(t: Table): void {
  if (handEndTimers.has(t.id) || readyNext.has(t.id)) return;
  readyNext.set(t.id, new Set()); // only explicit Next presses count
  // no timer: the result waits for everyone who's here (a table with nobody
  // present still moves on, as a bots' table does)
  const present = t.seats.some((s, i) => s && !s.isBot && s.connected && !t.away[i]);
  const ms = t.clockPreset === 'off' && present ? OFF_RESULT_MS : t.hasConnectedHuman() ? RESULT_MS : HAND_END_MS;
  handEndTimers.set(t.id, setTimeout(() => doAdvance(t), ms));
}

/** (re)arm the table's clock for the earliest human deadline */
function scheduleClock(t: Table): void {
  const prev = clockTimers.get(t.id);
  if (prev) clearTimeout(prev);
  clockTimers.delete(t.id);
  const now = Date.now();
  t.syncClock(now, baseMs(t));
  const next = t.nextDeadline(baseMs(t));
  if (next === null) return;
  clockTimers.set(t.id, setTimeout(() => onClock(t), Math.max(0, next - now) + 5));
}

/** a deadline passed: play the safe move for every seat that ran out of time */
function onClock(t: Table): void {
  clockTimers.delete(t.id);
  if (tables.get(t.id) !== t || !t.engine) return;
  const now = Date.now();
  let changed = false;
  for (const seat of t.expiredSeats(now, baseMs(t))) {
    // no safe move found (shouldn't happen): hand the seat to the bot rather
    // than re-arming the same expired deadline forever
    if (t.timeOut(seat, AWAY_AFTER) || t.setAway(seat, true)) changed = true;
  }
  if (changed) afterChange(t);
  else scheduleClock(t);
}

/** The claim window ran out for everyone still deciding: they pass. */
export function expireClaims(t: Table): void {
  if (!t.engine || t.engine.getState().hand.sub !== 'claim') return;
  t.autoPassClaims();
  afterChange(t);
}

// ---- bot reacts (see botreact.ts): public moments only, some of the time ----
const handKey = (wind: number, kyoku: number, honba: number) => `${wind}-${kyoku}-${honba}`;

function botsReact(t: Table, events: GameEvent[]): void {
  const st = t.engine?.getState();
  const bots = t.botSeats();
  if (!st || !bots.length || !events.length) return;
  if (events.some((e) => e.type === 'hand_end')) {
    const hand = t.history.at(-1);
    if (hand) stampLater(t, botStamps(bots, t.botMemory, { kind: 'hand', hand, handKey: handKey(hand.wind, hand.kyoku, hand.honba), hands: t.history.length, now: Date.now() }));
  } else if (events.some((e) => e.type === 'riichi' || e.type === 'dora')) {
    stampLater(t, botStamps(bots, t.botMemory, {
      kind: 'play',
      events,
      handKey: handKey(st.roundWind, st.kyoku, st.honba),
      hands: t.history.length,
      now: Date.now(),
      doubleRiichi: st.hand.doubleRiichi,
      doraCount: t.engine!.publicView(bots[0]!).doraIndicators.length,
    }));
  }
}

function stampLater(t: Table, stamps: BotStamp[]): void {
  for (const s of stamps) {
    setTimeout(() => {
      // the table may be gone, or a person may have taken the seat meanwhile
      if (tables.get(t.id) === t && t.seats[s.seat]?.isBot) t.react(s.seat, s.r);
    }, s.delay).unref();
  }
}

// ---- bots (empty seats, and seats whose player is away) ----
const BOT_MIN_MS = Number(process.env.BOT_MIN_MS ?? 600);
const BOT_JITTER_MS = Number(process.env.BOT_JITTER_MS ?? 500);
const botScheduled = new Set<string>(); // `${tableId}:${seat}` currently pending

const rnd = (n: number) => Math.floor(Math.random() * n);

/** Schedule a move for every bot-played seat that has a pending decision. */
function driveBots(t: Table): void {
  const eng = t.engine;
  if (!eng || eng.getState().phase !== 'playing') return;
  for (const seat of t.autoSeats()) {
    const key = `${t.id}:${seat}`;
    if (botScheduled.has(key)) continue;
    if (eng.legalActions(seat).length === 0) continue;
    botScheduled.add(key);
    setTimeout(() => {
      botScheduled.delete(key);
      if (tables.get(t.id) !== t) return; // evicted meanwhile
      if (!t.engine || t.engine.getState().phase !== 'playing') return;
      if (!t.autoSeats().includes(seat)) return; // its player came back meanwhile
      const legal = t.engine.legalActions(seat);
      if (!legal.length) return;
      let action: Action | null;
      try {
        action = chooseBotAction(t.engine.publicView(seat));
      } catch (e) {
        console.error('bot policy threw', e);
        action = legal.find((a) => a.type === 'pass') ?? legal.find((a) => a.type === 'discard') ?? null;
      }
      if (!action) return;
      let err = t.applyAction(seat, action);
      if (err) {
        // never let a bad pick hang the table: fall back to the safest legal move
        const safe = legal.find((a) => a.type === 'pass') ?? legal.find((a) => a.type === 'discard');
        err = safe ? t.applyAction(seat, safe) : err;
      }
      if (err) { driveBots(t); return; } // pathological; keep other seats moving
      afterChange(t);
    }, BOT_MIN_MS + rnd(BOT_JITTER_MS));
  }
}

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

export const tables = new Map<string, Table>();

function getOrCreateTable(id: string): Table {
  let t = tables.get(id);
  if (!t) {
    t = new Table(id);
    tables.set(id, t);
  }
  return t;
}

// ---- housekeeping: idle tables, dropped lobby seats ----
/** a table with no connected human for this long is dropped */
const IDLE_TABLE_MS = Number(process.env.IDLE_TABLE_MS ?? 30 * 60_000);
/** a finished game with nobody connected is dropped sooner */
const ENDED_TABLE_MS = Number(process.env.ENDED_TABLE_MS ?? 5 * 60_000);
/** before the game starts, a seat whose player left is freed after this */
const LOBBY_FREE_MS = Number(process.env.LOBBY_FREE_MS ?? 30_000);

function dropTable(t: Table): void {
  for (const k of [clockTimers, handEndTimers]) {
    const timer = k.get(t.id);
    if (timer) clearTimeout(timer);
    k.delete(t.id);
  }
  readyNext.delete(t.id);
  tables.delete(t.id);
  store?.remove(t.id);
}

/** evict tables nobody is using; returns how many were dropped */
export function sweepTables(now = Date.now()): number {
  let n = 0;
  for (const t of [...tables.values()]) {
    if (t.hasConnectedHuman()) continue;
    const ended = t.engine?.getState().phase === 'game_end';
    if (now - t.lastActive > (ended ? ENDED_TABLE_MS : IDLE_TABLE_MS)) {
      dropTable(t);
      n++;
    }
  }
  return n;
}

// ---- per-connection context ----
interface Ctx {
  tableId: string;
  seat: number;
  token: string;
}
const ctxOf = new WeakMap<WebSocket, Ctx>();

/**
 * The table and seat this socket may act for — only while it is still the
 * seat's live connection. A socket replaced by a reconnect, or whose seat was
 * freed or kicked, is a ghost: it loses its binding and can't act for whoever
 * sits there next.
 */
function bound(ws: WebSocket): { ctx: Ctx; t: Table } | null {
  const ctx = ctxOf.get(ws);
  if (!ctx) return null;
  const t = tables.get(ctx.tableId);
  if (!t || t.seats[ctx.seat]?.ws !== ws) {
    ctxOf.delete(ws);
    return null;
  }
  return { ctx, t };
}

/** close a socket that no longer holds a seat (and forget its binding) */
function retire(ws: WebSocket | null | undefined, reason?: 'kicked' | 'elsewhere'): void {
  if (!ws) return;
  ctxOf.delete(ws);
  if (reason) send(ws, { t: 'closed', reason });
  try {
    ws.close();
  } catch {
    /* already closing */
  }
}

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
    res.end(JSON.stringify({ seed: t.seed, rules: t.rules, actions: t.actionLog, names: t.names() }));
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

function send(ws: WebSocket, msg: ServerMsg): void {
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    /* ignore */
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

/** the client's address, only where the proxy vouches for it (Fly sets Fly-Client-IP) */
const ipOf = new WeakMap<WebSocket, string>();

function onConnection(ws: WebSocket, req?: IncomingMessage): void {
  const ip = req?.headers['fly-client-ip'];
  if (typeof ip === 'string' && ip) ipOf.set(ws, ip);
  ws.on('message', (data) => {
    const parsed = parseClientMsg(data.toString());
    if (!parsed.ok) {
      send(ws, { t: 'error', msg: parsed.error });
      return;
    }
    try {
      handle(ws, parsed.value);
    } catch (e) {
      // a bug in one handler must never take every table down with it
      console.error('handler failed', parsed.value.t, e);
      send(ws, { t: 'error', msg: 'server error' });
    }
  });

  ws.on('close', () => {
    const b = bound(ws);
    if (!b) return; // a replaced or retired socket: nothing to release
    const { ctx, t } = b;
    const seat = t.disconnect(ws);
    t.broadcastLobby();
    // mid-game: a player gone for AWAY_DISCONNECT_MS is played by a bot until
    // they reconnect (their turns are timed out meanwhile)
    if (seat !== null && t.started) {
      setTimeout(() => {
        if (tables.get(t.id) !== t || t.seats[seat]?.connected) return;
        // a timer from an earlier drop must not cut a later absence short
        if (Date.now() - (t.droppedAt[seat] ?? Date.now()) < AWAY_DISCONNECT_MS - 5) return;
        if (t.setAway(seat, true)) afterChange(t);
      }, AWAY_DISCONNECT_MS).unref();
      checkAdvance(t); // the result screen may have been waiting only on them
    }
    // before the game starts, a player who doesn't come back frees the seat
    if (seat !== null && !t.started) {
      const token = ctx.token;
      setTimeout(() => {
        if (tables.get(t.id) === t && t.freeIfGone(seat, token, LOBBY_FREE_MS)) {
          store?.save(t);
          t.broadcastLobby();
        }
      }, LOBBY_FREE_MS + 20).unref();
    }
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
      if (bound(ws)) {
        // one seat per connection: a socket can't take a second seat
        send(ws, { t: 'error', msg: 'already seated' });
        return;
      }
      const t = getOrCreateTable(msg.table);
      const ip = ipOf.get(ws);
      if (t.isBanned(msg.token, ip)) {
        send(ws, { t: 'closed', reason: 'kicked' });
        return;
      }
      const previous = msg.token ? t.seats.find((x) => x?.token === msg.token)?.ws : null;
      const res = t.join(msg.name, ws, msg.token, msg.seat, ip);
      // a reconnect replaces the seat's socket: the old one (another tab, a
      // stale connection) is told so, and stops knocking
      if (res && previous && previous !== ws) retire(previous, 'elsewhere');

      if (!res) {
        const mine = !!msg.token && t.seats.some((x) => x?.token === msg.token);
        send(ws, { t: 'closed', reason: mine ? 'full' : t.locked ? 'locked' : t.nameSeated(msg.name) ? 'seated' : 'full' });
        return;
      }
      ctxOf.set(ws, { tableId: t.id, seat: res.seat, token: res.token });
      send(ws, { t: 'joined', seat: res.seat, token: res.token, table: t.id, ...(BUILD ? { build: BUILD } : {}), ...(res.replaced ? { replaced: res.replaced } : {}) });
      store?.save(t);
      t.broadcastLobby();
      // if the game is already running (reconnect), send the current view
      if (t.started && t.engine) {
        // back at the table (or taking over a seat the server was playing):
        // the seat is theirs, not the bot's
        if (res.took || t.setAway(res.seat, false)) afterChange(t);
        else t.send(res.seat, t.viewMsg(res.seat));
      }
      return;
    }

    case 'start': {
      const b = bound(ws);
      if (!b) return;
      const { ctx, t } = b;
      if (!t.canStart(ctx.token)) {
        send(ws, { t: 'error', msg: 'cannot start (need 4 connected players; host only)' });
        return;
      }
      t.start();
      t.newHandClocks(bankMs(t));
      t.broadcastLobby();
      afterChange(t); // a bot dealer opens the game
      return;
    }

    case 'addbot': {
      const b = bound(ws);
      if (!b) return;
      const { ctx, t } = b;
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
      const b = bound(ws);
      if (!b) return;
      const { ctx, t } = b;
      if (!t.isHost(ctx.token) || t.started) {
        send(ws, { t: 'error', msg: 'only the host can change rules, before start' });
        return;
      }
      t.rules = { ...t.rules, ...msg.rules }; // already reduced to known keys/values
      store?.save(t);
      t.broadcastLobby();
      return;
    }

    case 'clock': {
      const b = bound(ws);
      if (!b) return;
      const { ctx, t } = b;
      if (!t.isHost(ctx.token) || t.started) {
        send(ws, { t: 'error', msg: 'only the host can change the clock, before start' });
        return;
      }
      t.clockPreset = msg.preset;
      store?.save(t);
      t.broadcastLobby();
      return;
    }

    case 'rematch': {
      // after the final standings: the same table again, same seats, with a
      // running session total
      const b = bound(ws);
      if (!b) return;
      const { t } = b;
      if (t.engine?.getState().phase !== 'game_end') return;
      t.rematch();
      t.newHandClocks(bankMs(t));
      t.broadcastLobby();
      afterChange(t);
      return;
    }

    case 'kick': {
      const b = bound(ws);
      if (!b) return;
      const { ctx, t } = b;
      if (!t.isHost(ctx.token) || msg.seat === ctx.seat) {
        send(ws, { t: 'error', msg: 'only the host can remove a player' });
        return;
      }
      const gone = t.kick(msg.seat);
      retire(gone, 'kicked');
      store?.save(t);
      t.broadcastLobby();
      // in a game the seat is a bot's now: it plays on from here
      if (t.started && t.engine) afterChange(t);
      return;
    }

    case 'coach': {
      const b = bound(ws);
      if (!b) return;
      const { ctx, t } = b;
      if (!t.isHost(ctx.token) || t.started) {
        send(ws, { t: 'error', msg: 'only the host can set up a learning table, before start' });
        return;
      }
      t.coach = msg.on;
      // a learning table takes its time
      if (msg.on && t.clockPreset === 'normal') t.clockPreset = 'relaxed';
      store?.save(t);
      t.broadcastLobby();
      return;
    }

    case 'lock': {
      const b = bound(ws);
      if (!b) return;
      const { ctx, t } = b;
      if (!t.isHost(ctx.token)) {
        send(ws, { t: 'error', msg: 'only the host can lock the table' });
        return;
      }
      t.locked = msg.on;
      store?.save(t);
      t.broadcastLobby();
      return;
    }

    case 'action': {
      const b = bound(ws);
      if (!b) return;
      const { ctx, t } = b;
      const err = t.applyAction(ctx.seat, msg.action);
      if (err) {
        send(ws, { t: 'error', msg: err });
        return;
      }
      t.timeouts[ctx.seat] = 0; // a real move: they're here
      t.setAway(ctx.seat, false);
      afterChange(t); // the move may hand the turn to a bot
      return;
    }

    case 'react': {
      const b = bound(ws);
      if (!b) return;
      // over the rate: dropped without a word. A bot may answer one that went
      // out now (not one held through a claim window: the answer would land
      // at the same instant)
      if (b.t.react(b.ctx.seat, msg.r) === 'sent') {
        stampLater(b.t, botStamps(b.t.botSeats(), b.t.botMemory, { kind: 'reply', from: b.ctx.seat, r: msg.r, now: Date.now() }));
      }
      return;
    }

    case 'back': {
      // "I'm back": take the seat back from the bot
      const b = bound(ws);
      if (!b) return;
      const { ctx, t } = b;
      if (t.setAway(ctx.seat, false)) afterChange(t);
      checkAdvance(t);
      return;
    }

    case 'next': {
      const b = bound(ws);
      if (!b) return;
      const { ctx, t } = b;
      if (t.engine?.getState().phase !== 'hand_end') return;
      readyNext.get(t.id)?.add(ctx.seat);
      checkAdvance(t);
      return;
    }
  }
}

/** Restart a restored table's clocks and bots (they don't survive a restart on their own). */
export function rearm(t: Table): void {
  if (!t.engine) return;
  t.newHandClocks(bankMs(t));
  if (t.engine.getState().phase === 'hand_end') scheduleHandAdvance(t);
  else {
    driveBots(t);
    scheduleClock(t);
  }
}

/** Tell every connected player the server is going down, then exit. */
function shutdown(wss: WebSocketServer, signal: string): void {
  console.log(`${signal}: closing ${tables.size} table(s)`);
  for (const ws of wss.clients) send(ws, { t: 'closed', reason: 'update' });
  setTimeout(() => process.exit(0), 300).unref();
}

export function start(port = PORT) {
  // snapshots are opt-in: on Fly the disk resets with every deploy anyway
  if (process.env.DATA_DIR) {
    store = new Store(process.env.DATA_DIR);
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
