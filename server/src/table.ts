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

  constructor(id: string, rules: Partial<RuleConfig> = {}) {
    this.id = id;
    this.rules = { ...DEFAULT_RULES, ...rules };
    this.seed = randomUUID();
  }

  private seatOfToken(token: string): number {
    return this.seats.findIndex((s) => s?.token === token);
  }

  /** Join (or reconnect by token). Returns the seat + token, or null if full. */
  join(name: string, ws: WebSocket, token?: string): { seat: number; token: string } | null {
    if (token) {
      const existing = this.seatOfToken(token);
      if (existing >= 0) {
        const seat = this.seats[existing]!;
        seat.ws = ws;
        seat.connected = true;
        if (name) seat.name = name;
        return { seat: existing, token };
      }
    }
    const free = this.seats.findIndex((s) => s === null);
    if (free < 0) return null;
    const newToken = randomUUID();
    this.seats[free] = { token: newToken, name: name || `Player ${free + 1}`, ws, connected: true };
    if (!this.hostToken) this.hostToken = newToken;
    return { seat: free, token: newToken };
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

  disconnect(ws: WebSocket): void {
    for (const s of this.seats) {
      if (s?.ws === ws) {
        s.ws = null;
        s.connected = false;
      }
    }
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

  /** Apply a validated action from the given seat; returns an error string or null. */
  applyAction(seat: number, action: Action): string | null {
    if (!this.engine) return 'game not started';
    if (action.type === 'advance') return 'use next, not action';
    if (action.seat !== seat) return 'cannot act for another seat';
    try {
      this.lastEvents = this.engine.apply(action);
      this.actionLog.push(action);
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
        evs.push(...this.engine.apply({ type: 'pass', seat }));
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
