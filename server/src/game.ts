/**
 * The game's rules of conduct: tables, seats, the turn clock, bots, and what
 * each message does. It knows nothing of HTTP, sockets or disks, so it runs
 * the same in Node (index.ts) and in the browser of whoever hosts a table
 * (client/src/lib/p2p.ts).
 *
 * Every frame is untrusted: parsed by validate.ts, handled inside try/catch,
 * and actions are matched against the engine's legal list before applying.
 */

import type { ClientMsg, Action, ServerMsg, GameEvent } from '@mahjong/shared';
import { chooseBotAction } from '@mahjong/engine';
import { Table } from './table.js';
import type { Socket } from './socket.js';
import { parseClientMsg } from './validate.js';
import { botStamps, type BotStamp } from './botreact.js';

/** tunables; a browser has none */
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
/** a timer that doesn't keep a Node process alive */
function later(f: () => void, ms: number): void {
  const t = setTimeout(f, ms) as unknown as { unref?: () => void };
  t.unref?.();
}

/** where tables are saved after every change, if anywhere */
export interface TableStore {
  save(t: Table): void;
  remove(id: string): void;
}
let store: TableStore | null = null;
/** build id of the client players should run */
let BUILD = '';
export function configure(c: { store?: TableStore; build?: string }): void {
  if (c.store) store = c.store;
  if (c.build !== undefined) BUILD = c.build;
}

// ---- table flow ----
// Every state change goes through afterChange(): save, broadcast, then arm
// whatever the new state needs — the result screen, the turn clock, the bots.

// the result screen: it waits for every connected human's Next, but never
// longer than RESULT_MS (an absent player can't hold the table). A table of
// bots only moves on after HAND_END_MS.
const HAND_END_MS = Number(env.HAND_END_MS ?? 7000);
const RESULT_MS = Number(env.RESULT_MS ?? 30_000);
const handEndTimers = new Map<string, ReturnType<typeof setTimeout>>();
const readyNext = new Map<string, Set<number>>();

// the turn clock (Mahjong Soul style): each decision has CLOCK_BASE_MS free,
// then eats into a per-hand bank of CLOCK_BANK_MS. When both run out the server
// plays a safe move (discard the drawn tile / pass a call). After AWAY_AFTER
// timeouts in a row, or AWAY_DISCONNECT_MS disconnected, a bot plays the seat
// until its player comes back.
const CLOCK_BASE_MS = Number(env.CLOCK_BASE_MS ?? 5000);
const CLOCK_BANK_MS = Number(env.CLOCK_BANK_MS ?? 20_000);
/** a table's clock: the host can pick "relaxed" (3x) for a teaching game, or "off" */
const clockMul = (t: Table) => (t.clockPreset === 'relaxed' ? 3 : 1);
// "off" shows no clock and never hurries anyone, but one idle seat must not
// hold a table hostage: past OFF_CAP_MS on one decision the safe move is played
// (and, as ever, three in a row hand the seat to the bot); a result screen
// moves on after OFF_RESULT_MS
const OFF_CAP_MS = Number(env.OFF_CAP_MS ?? 90_000);
const OFF_RESULT_MS = Number(env.OFF_RESULT_MS ?? 120_000);
const baseMs = (t: Table) => (t.clockPreset === 'off' ? OFF_CAP_MS : CLOCK_BASE_MS * clockMul(t));
const bankMs = (t: Table) => (t.clockPreset === 'off' ? 0 : CLOCK_BANK_MS * clockMul(t));
const AWAY_AFTER = Number(env.AWAY_AFTER ?? 3);
const AWAY_DISCONNECT_MS = Number(env.AWAY_DISCONNECT_MS ?? 60_000);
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

/** the next game, once every human still connected has pressed Play again */
function checkRematch(t: Table): void {
  if (!t.allAgain()) return;
  t.rematch();
  t.newHandClocks(bankMs(t));
  t.broadcastLobby();
  afterChange(t);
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
    later(() => {
      // the table may be gone, or a person may have taken the seat meanwhile
      if (tables.get(t.id) === t && t.seats[s.seat]?.isBot) t.react(s.seat, s.r);
    }, s.delay);
  }
}

// ---- bots (empty seats, and seats whose player is away) ----
const BOT_MIN_MS = Number(env.BOT_MIN_MS ?? 600);
const BOT_JITTER_MS = Number(env.BOT_JITTER_MS ?? 500);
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
const IDLE_TABLE_MS = Number(env.IDLE_TABLE_MS ?? 30 * 60_000);
/** a finished game with nobody connected is dropped sooner */
const ENDED_TABLE_MS = Number(env.ENDED_TABLE_MS ?? 5 * 60_000);
/** before the game starts, a seat whose player left is freed after this */
const LOBBY_FREE_MS = Number(env.LOBBY_FREE_MS ?? 30_000);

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
const ctxOf = new WeakMap<Socket, Ctx>();
/** the client's address, only where a proxy vouches for it */
const ipOf = new WeakMap<Socket, string>();

/**
 * The table and seat this socket may act for — only while it is still the
 * seat's live connection. A socket replaced by a reconnect, or whose seat was
 * freed or kicked, is a ghost: it loses its binding and can't act for whoever
 * sits there next.
 */
function bound(ws: Socket): { ctx: Ctx; t: Table } | null {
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
function retire(ws: Socket | null | undefined, reason?: 'kicked' | 'elsewhere'): void {
  if (!ws) return;
  ctxOf.delete(ws);
  if (reason) send(ws, { t: 'closed', reason });
  try {
    ws.close();
  } catch {
    /* already closing */
  }
}

function send(ws: Socket, msg: ServerMsg): void {
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    /* ignore */
  }
}

/** A player's connection: feed it their frames, and say when it's gone. `only`: the one table it may join. */
export function connect(ws: Socket, opts: { ip?: string; only?: string } = {}): { message(data: string): void; closed(): void } {
  if (opts.ip) ipOf.set(ws, opts.ip);
  return {
    message(data) {
      const parsed = parseClientMsg(data);
      if (!parsed.ok) {
        send(ws, { t: 'error', msg: parsed.error });
        return;
      }
      if (opts.only && parsed.value.t === 'join' && parsed.value.table !== opts.only) {
        send(ws, { t: 'error', msg: 'not this table' });
        return;
      }
      try {
        handle(ws, parsed.value);
      } catch (e) {
        // a bug in one handler must never take every table down with it
        console.error('handler failed', parsed.value.t, e);
        send(ws, { t: 'error', msg: 'server error' });
      }
    },
    closed() {
      const b = bound(ws);
      if (!b) return; // a replaced or retired socket: nothing to release
      const seat = b.t.disconnect(ws);
      b.t.broadcastLobby();
      if (seat === null) return;
      waitFor(b.t, seat);
      if (b.t.started) checkAdvance(b.t); // the result screen may have been waiting only on them
      checkRematch(b.t); // and so may the next game
    },
  };
}

/** a player is gone: give them a while, then a bot plays (mid-game) or the seat is freed (before) */
function waitFor(t: Table, seat: number): void {
  const token = t.seats[seat]!.token;
  if (t.started)
    later(() => {
      if (tables.get(t.id) !== t || t.seats[seat]?.connected) return;
      // a timer from an earlier drop must not cut a later absence short
      if (Date.now() - (t.droppedAt[seat] ?? Date.now()) < AWAY_DISCONNECT_MS - 5) return;
      if (t.setAway(seat, true)) afterChange(t);
    }, AWAY_DISCONNECT_MS);
  else
    later(() => {
      if (tables.get(t.id) === t && t.freeIfGone(seat, token, LOBBY_FREE_MS)) {
        store?.save(t);
        t.broadcastLobby();
      }
    }, LOBBY_FREE_MS + 20);
}

function handle(ws: Socket, msg: ClientMsg): void {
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
      // running session total, once everyone here has asked for it
      const b = bound(ws);
      if (!b) return;
      const { ctx, t } = b;
      if (t.engine?.getState().phase !== 'game_end') return;
      t.again.add(ctx.seat);
      if (t.allAgain()) checkRematch(t);
      else t.broadcastLobby(); // who's in, and who we're waiting for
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
      checkRematch(t); // the next game may have been waiting only on them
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

    case 'record': {
      // the whole game, every hand of it: only once it is over
      const b = bound(ws);
      if (b?.t.engine?.getState().phase === 'game_end') send(ws, { t: 'record', record: b.t.record() });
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
  t.seats.forEach((s, i) => {
    if (!s || s.isBot || s.connected) return;
    t.droppedAt[i] = Date.now();
    waitFor(t, i);
  });
  if (!t.engine) return;
  t.newHandClocks(bankMs(t));
  if (t.engine.getState().phase === 'hand_end') scheduleHandAdvance(t);
  else {
    driveBots(t);
    scheduleClock(t);
  }
}

