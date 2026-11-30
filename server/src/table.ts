/**
 * A single table: up to 4 seats, an authoritative GameEngine, and the action
 * log needed to persist/replay. Pause-on-disconnect: seat state survives a lost
 * socket and is reclaimed by token.
 */

import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  GameEngine,
  DEFAULT_RULES,
  type RuleConfig,
  type Action,
  type GameEvent,
} from '@mahjong/engine';
import type { ServerMsg, LobbyState } from '@mahjong/shared';
import { matchLegal } from './validate.js';

export interface Seat {
  token: string;
  name: string;
  ws: WebSocket | null;
  connected: boolean;
  isBot?: boolean;
}

export interface TableSnapshot {
  id: string;
  seed: string;
  rules: RuleConfig;
  hostToken: string | null;
  started: boolean;
  seats: ({ token: string; name: string; isBot?: boolean } | null)[];
  actionLog: Action[];
}

export class Table {
  readonly id: string;
  rules: RuleConfig;
  seats: (Seat | null)[] = [null, null, null, null];
  hostToken: string | null = null;
  engine: GameEngine | null = null;
  started = false;
  actionLog: Action[] = [];
  seed: string;
  /** events emitted by the most recent engine step, for the activity feed */
  lastEvents: GameEvent[] = [];
  /** tokens the host removed: they can't rejoin this table */
  banned = new Set<string>();
  /** last time anything happened here (for evicting idle tables) */
  lastActive = Date.now();
  /** when each seat dropped its connection (for freeing lobby seats) */
  droppedAt: (number | null)[] = [null, null, null, null];

  constructor(id: string, rules: Partial<RuleConfig> = {}) {
    this.id = id;
    this.rules = { ...DEFAULT_RULES, ...rules };
    this.seed = randomUUID();
  }

  private seatOfToken(token: string): number {
    return this.seats.findIndex((s) => s?.token === token);
  }

  /**
   * Join (or reconnect by token). `preferSeat` is the seat a player had before
   * a server restart: given back when free. Returns the seat + token, or null
   * if there's no seat for them (or the host removed them: see isBanned).
   */
  join(name: string, ws: WebSocket, token?: string, preferSeat?: number): { seat: number; token: string } | null {
    this.lastActive = Date.now();
    if (token && this.banned.has(token)) return null;
    if (token) {
      const existing = this.seatOfToken(token);
      if (existing >= 0) {
        const seat = this.seats[existing]!;
        seat.ws = ws;
        seat.connected = true;
        this.droppedAt[existing] = null;
        if (name) seat.name = name;
        return { seat: existing, token };
      }
    }
    if (this.started) return null; // a running game has no room for newcomers
    const free =
      preferSeat !== undefined && this.seats[preferSeat] === null ? preferSeat : this.seats.findIndex((s) => s === null);
    if (free < 0) return null;
    // keep the client's token if it has one, so a reconnect after a restart
    // recognises them (tokens are unguessable UUIDs, never shared)
    const newToken = token ?? randomUUID();
    this.seats[free] = { token: newToken, name: name || `Player ${free + 1}`, ws, connected: true };
    this.droppedAt[free] = null;
    if (!this.hostToken) this.hostToken = newToken;
    return { seat: free, token: newToken };
  }

  isBanned(token?: string): boolean {
    return !!token && this.banned.has(token);
  }

  /** Host-only, before start: free a seat and bar its token. Returns the removed socket. */
  kick(seat: number): WebSocket | null {
    const s = this.seats[seat];
    if (!s || this.started) return null;
    if (!s.isBot) this.banned.add(s.token);
    this.seats[seat] = null;
    this.droppedAt[seat] = null;
    this.passHost();
    return s.ws;
  }

  /** Before start: free a seat whose player dropped `graceMs` ago and never came back. */
  freeIfGone(seat: number, token: string, graceMs = 0): boolean {
    const s = this.seats[seat];
    if (!s || this.started || s.token !== token || s.connected) return false;
    // an older timer from an earlier drop must not cut a later absence short
    const since = this.droppedAt[seat] ?? null;
    if (since === null || Date.now() - since < graceMs) return false;
    this.seats[seat] = null;
    this.droppedAt[seat] = null;
    this.passHost();
    return true;
  }

  /** if the host's seat is gone, the first remaining human becomes host */
  private passHost(): void {
    if (this.hostToken && this.seatOfToken(this.hostToken) >= 0) return;
    this.hostToken = this.seats.find((s) => s && !s.isBot)?.token ?? null;
  }

  /** any human with a live connection? */
  hasConnectedHuman(): boolean {
    return this.seats.some((s) => s && !s.isBot && s.connected);
  }

  /** Fill the next empty seat with a random-play bot (host-only, pre-start). */
  addBot(): number | null {
    const free = this.seats.findIndex((s) => s === null);
    if (free < 0) return null;
    const n = this.seats.filter((s) => s?.isBot).length + 1;
    this.seats[free] = {
      token: randomUUID(),
      name: `Bot ${n}`,
      ws: null,
      connected: true,
      isBot: true,
    };
    return free;
  }

  /** Seat indices currently occupied by a bot. */
  botSeats(): number[] {
    return this.seats.flatMap((s, i) => (s?.isBot ? [i] : []));
  }

  /** a socket closed: returns the seat it held (if any) */
  disconnect(ws: WebSocket): number | null {
    for (let i = 0; i < 4; i++) {
      const s = this.seats[i];
      if (s?.ws === ws) {
        s.ws = null;
        s.connected = false;
        this.droppedAt[i] = Date.now();
        // idle time counts from when people leave, not from the last move
        this.lastActive = Date.now();
        return i;
      }
    }
    return null;
  }

  filledCount(): number {
    return this.seats.filter((s) => s !== null).length;
  }

  connectedCount(): number {
    return this.seats.filter((s) => s?.connected).length;
  }

  isHost(token: string): boolean {
    return this.hostToken === token;
  }

  names(): string[] {
    return this.seats.map((s, i) => s?.name ?? `Seat ${i + 1}`);
  }

  canStart(token: string): boolean {
    return (
      !this.started &&
      this.isHost(token) &&
      this.filledCount() === 4 &&
      this.connectedCount() === 4
    );
  }

  start(): void {
    this.engine = GameEngine.newGame(this.seed, this.rules);
    this.started = true;
  }

  /**
   * Apply an action from the given seat; returns an error string or null.
   * Only actions the engine currently offers this seat are applied (the
   * engine itself trusts its input).
   */
  applyAction(seat: number, action: Action): string | null {
    if (!this.engine) return 'game not started';
    if (action.type === 'advance') return 'use next, not action';
    if (action.seat !== seat) return 'cannot act for another seat';
    const legal = matchLegal(action, this.engine.legalActions(seat));
    if (!legal) return 'that move is not available right now';
    try {
      this.lastEvents = this.engine.apply(legal);
      this.actionLog.push(legal);
      this.lastActive = Date.now();
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  }

  /** Advance to the next hand after a result (event-sourced, so replay reproduces it). */
  advanceHand(): void {
    if (!this.engine || this.engine.getState().phase !== 'hand_end') return;
    this.lastEvents = this.engine.apply({ type: 'advance' });
    this.actionLog.push({ type: 'advance' });
  }

  /** Auto-pass every claimant that hasn't responded (claim-window timeout). */
  autoPassClaims(): void {
    if (!this.engine) return;
    const evs: GameEvent[] = [];
    for (const seat of this.engine.pendingClaimants()) {
      try {
        const pass: Action = { type: 'pass', seat };
        evs.push(...this.engine.apply(pass));
        // logged like any other move, or a replay after restart diverges
        this.actionLog.push(pass);
      } catch {
        /* ignore */
      }
    }
    this.lastEvents = evs;
  }

  lobby(): LobbyState {
    return {
      table: this.id,
      players: this.seats.flatMap((s, i) =>
        s ? [{ seat: i, name: s.name, connected: s.connected, ...(s.isBot ? { bot: true } : {}) }] : [],
      ),
      host: this.seats.findIndex((s) => s?.token === this.hostToken),
      started: this.started,
      rules: this.rules,
    };
  }

  /** Serializable snapshot for persistence (no live sockets). */
  snapshot(): TableSnapshot {
    return {
      id: this.id,
      seed: this.seed,
      rules: this.rules,
      hostToken: this.hostToken,
      started: this.started,
      seats: this.seats.map((s) =>
        s ? { token: s.token, name: s.name, ...(s.isBot ? { isBot: true } : {}) } : null,
      ),
      actionLog: this.actionLog,
    };
  }

  /** Rebuild a table from a snapshot: seats present but disconnected until they reconnect. */
  static restore(snap: TableSnapshot): Table {
    const t = new Table(snap.id, snap.rules);
    t.seed = snap.seed;
    t.rules = snap.rules;
    t.hostToken = snap.hostToken;
    t.actionLog = snap.actionLog;
    t.seats = snap.seats.map((s) =>
      s
        ? { token: s.token, name: s.name, ws: null, connected: !!s.isBot, ...(s.isBot ? { isBot: true } : {}) }
        : null,
    );
    if (snap.started) {
      t.engine = GameEngine.replay(snap.seed, snap.rules, snap.actionLog);
      t.started = true;
    }
    return t;
  }

  send(seat: number, msg: ServerMsg): void {
    const s = this.seats[seat];
    if (s?.ws && s.connected) {
      try {
        s.ws.send(JSON.stringify(msg));
      } catch {
        /* ignore broken pipe */
      }
    }
  }

  broadcastLobby(): void {
    const lobby = this.lobby();
    for (let i = 0; i < 4; i++) this.send(i, { t: 'lobby', lobby });
  }

  broadcastViews(): void {
    if (!this.engine) return;
    const names = this.names();
    for (let i = 0; i < 4; i++) {
      if (this.seats[i]?.connected) {
        this.send(i, { t: 'view', view: this.engine.publicView(i, names) });
      }
    }
  }

  /** Push the notable public events from the last step to the activity feed.
   * Only events everyone may see (calls, riichi, new dora) — never a private
   * draw, which would leak the drawn tile. */
  private static PUBLIC_EVENTS = new Set<GameEvent['type']>(['call', 'riichi', 'dora']);
  broadcastEvents(): void {
    const evs = this.lastEvents;
    this.lastEvents = [];
    for (const ev of evs) {
      if (!Table.PUBLIC_EVENTS.has(ev.type)) continue;
      for (let i = 0; i < 4; i++) {
        if (this.seats[i]?.connected) this.send(i, { t: 'event', event: ev });
      }
    }
  }
}
