/**
 * A single table: up to 4 seats, an authoritative GameEngine, and the action
 * log needed to persist/replay. Pause-on-disconnect: seat state survives a lost
 * socket and is reclaimed by token.
 */

import {
  GameEngine,
  DEFAULT_RULES,
  type RuleConfig,
  type Action,
  type GameEvent,
} from '@mahjong/engine';
import type { ServerMsg, GameRecord, LobbyState, SeatClock, HandSummary, Bucket, ClockPreset, EndedGame } from '@mahjong/shared';
import { newBucket, takeReact } from '@mahjong/shared';
import type { Socket } from './socket.js';
import { matchLegal } from './validate.js';
import { newMemory } from './botreact.js';

const randomUUID = () => crypto.randomUUID();

export interface Seat {
  token: string;
  name: string;
  ws: Socket | null;
  connected: boolean;
  isBot?: boolean;
  /** the client address, when a proxy vouches for it (Fly-Client-IP): kicks bar it too */
  ip?: string;
}

export interface TableSnapshot {
  id: string;
  seed: string;
  rules: RuleConfig;
  hostToken: string | null;
  started: boolean;
  seats: ({ token: string; name: string; isBot?: boolean } | null)[];
  actionLog: Action[];
  // absent from older saves
  clock?: ClockPreset;
  locked?: boolean;
  coach?: boolean;
  history?: HandSummary[];
  ended?: EndedGame | null;
  session?: { games: number; totals: number[] };
  banned?: string[];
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
  /** and their addresses (a new browser has a new token; the address stays) */
  bannedIps = new Set<string>();
  /** the host locked the table: nobody new sits down (seats come back only by token) */
  locked = false;
  /** a learning table: every player gets tile labels and a Hint */
  coach = false;
  /** last time anything happened here (for evicting idle tables) */
  lastActive = Date.now();
  /** when each seat dropped its connection (for freeing lobby seats) */
  droppedAt: (number | null)[] = [null, null, null, null];

  // ---- turn clock (see index.ts for the policy) ----
  /** seats a bot plays because their player is away */
  away = [false, false, false, false];
  /** consecutive clock timeouts per seat */
  timeouts = [0, 0, 0, 0];
  /** per-hand time bank left, ms */
  bank = [0, 0, 0, 0];
  /** when each seat's current decision started (null: not deciding) */
  pendingSince: (number | null)[] = [null, null, null, null];
  /** which decision that is (a call, a pass into a draw, a kan… each starts a new one) */
  decisionKey: (string | null)[] = [null, null, null, null];
  /** the bank each seat started this hand with (for drawing the bar to scale) */
  bankTotal = 0;
  /** every finished hand, in order */
  history: HandSummary[] = [];
  /** once the game is over: which game it was, and who played it */
  ended: EndedGame | null = null;
  /** turn clock preset chosen in the lobby */
  clockPreset: ClockPreset = 'normal';
  /** reacts: each seat's rate bucket, and reacts held back during a claim window */
  reactBuckets: Bucket[] = [0, 1, 2, 3].map(() => newBucket());
  heldReacts: { seat: number; r: number }[] = [];
  /** what each bot last reacted to (one react a hand; a cooldown on answering people) */
  botMemory = newMemory();
  /** games played at this table and each seat's running total (final points) */
  session = { games: 0, totals: [0, 0, 0, 0] };

  /** seats that pressed Play again after the final standings */
  again = new Set<number>();

  /** someone wants another game, and every human still connected (the host too) has said so */
  allAgain(): boolean {
    const here = this.seats.flatMap((s, i) => (s && !s.isBot && s.connected ? [i] : []));
    return this.engine?.getState().phase === 'game_end' && here.length > 0 && here.every((i) => this.again.has(i));
  }

  /** start the next game at the same table, same seats; adds the last result to the session */
  rematch(): void {
    const st = this.engine?.getState();
    if (st?.phase !== 'game_end') return;
    this.botMemory = newMemory(); // hand keys and the hand count start over
    for (const p of st.standings ?? []) this.session.totals[p.seat]! += p.finalPoints;
    this.session.games += 1;
    this.seed = randomUUID();
    this.engine = GameEngine.newGame(this.seed, this.rules);
    this.actionLog = [];
    this.history = [];
    this.ended = null;
    this.lastEvents = [];
    this.again.clear();
    // a player who left isn't back: a bot plays until they are
    this.away = this.seats.map((s) => !!s && !s.isBot && !s.connected);
    this.timeouts = [0, 0, 0, 0];
    this.lastActive = Date.now();
  }

  /** the finished game, its players fixed the first time it is asked for */
  private endedGame(): EndedGame {
    return (this.ended ??= { id: randomUUID(), seats: this.seats.map((s, i) => ({ name: s?.name ?? `Seat ${i + 1}`, ...(s?.isBot || !s ? { bot: true } : {}) })) });
  }

  /** add the hand that just ended to the history (once) */
  recordHand(): void {
    const st = this.engine?.getState();
    if (st?.phase === 'game_end') this.endedGame();
    const r = st?.lastResult;
    if (!st || !r || (st.phase !== 'hand_end' && st.phase !== 'game_end')) return;
    const last = this.history.at(-1);
    if (last && last.wind === st.roundWind && last.kyoku === st.kyoku && last.honba === st.honba && last.deltas.join() === r.deltas.join()) return;
    this.history.push({
      wind: st.roundWind,
      kyoku: st.kyoku,
      honba: st.honba,
      type: r.type,
      wins: r.wins.map((w) => ({
        seat: w.seat,
        from: w.from,
        tsumo: w.tsumo,
        han: w.score.han,
        fu: w.score.fu,
        points: w.score.points,
        limit: w.score.limit,
        yakuman: w.score.yakuman,
      })),
      ...(r.tenpai ? { tenpai: r.tenpai } : {}),
      ...(r.nagashi ? { nagashi: r.nagashi } : {}),
      deltas: [...r.deltas],
      scores: [...st.scores],
    });
  }
  /** free time per decision, as last used by syncClock (for views) */
  clockBase = 0;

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
  join(name: string, ws: Socket, token?: string, preferSeat?: number, ip?: string): { seat: number; token: string; took?: boolean; replaced?: string } | null {
    this.lastActive = Date.now();
    if (this.isBanned(token, ip)) return null;
    if (token) {
      const existing = this.seatOfToken(token);
      if (existing >= 0) {
        const seat = this.seats[existing]!;
        seat.ws = ws;
        seat.connected = true;
        if (ip) seat.ip = ip;
        this.droppedAt[existing] = null;
        if (name) seat.name = this.uniqueName(name, existing);
        return { seat: existing, token };
      }
    }
    // a seat is never handed over by name: only its own browser (token) gets it back
    if (this.locked || this.nameSeated(name)) return null;
    if (this.started) return this.takeBotSeat(name, ws, token, ip);
    const free =
      preferSeat !== undefined && this.seats[preferSeat] === null ? preferSeat : this.seats.findIndex((s) => s === null);
    if (free < 0) return null;
    // keep the client's token if it has one, so a reconnect after a restart
    // recognises them (tokens are unguessable UUIDs, never shared)
    const newToken = token ?? randomUUID();
    this.seats[free] = { token: newToken, name: this.uniqueName(name, free) || `Player ${free + 1}`, ws, connected: true, ...(ip ? { ip } : {}) };
    this.droppedAt[free] = null;
    if (!this.hostToken) this.hostToken = newToken;
    return { seat: free, token: newToken };
  }

  /** a running game: a friend arriving late takes a bot's seat (unless the table is locked) */
  private takeBotSeat(name: string, ws: Socket, token?: string, ip?: string): { seat: number; token: string; took: true; replaced: string } | null {
    const seat = this.seats.findIndex((s) => !!s?.isBot);
    if (seat < 0) return null;
    const old = this.seats[seat]!;
    const newToken = token ?? randomUUID();
    this.seats[seat] = { token: newToken, name: this.uniqueName(name, seat) || old.name, ws, connected: true, ...(ip ? { ip } : {}) };
    this.away[seat] = false;
    this.timeouts[seat] = 0;
    this.droppedAt[seat] = null;
    return { seat, token: newToken, took: true, replaced: old.name };
  }

  /** a name no one else at the table has (case and spacing aside): "Mia", else "Mia 2" */
  private uniqueName(name: string, seat: number): string {
    const taken = new Set(this.seats.flatMap((s, i) => (s && i !== seat ? [s.name.trim().toLowerCase()] : [])));
    let out = name;
    for (let n = 2; out && taken.has(out.trim().toLowerCase()); n++) out = `${name.slice(0, 13)} ${n}`;
    return out;
  }

  /** a human at this table goes by this name (a newcomer can't take it: no impersonating a player) */
  nameSeated(name: string): boolean {
    const n = name.trim().toLowerCase();
    return !!n && this.seats.some((s) => !!s && !s.isBot && s.name.trim().toLowerCase() === n);
  }

  isBanned(token?: string, ip?: string): boolean {
    return (!!token && this.banned.has(token)) || (!!ip && this.bannedIps.has(ip));
  }

  /**
   * Host-only: remove a player and bar them (their token, and their address
   * where known). Before the start the seat empties; in a game a bot takes it.
   * Returns the removed socket.
   */
  kick(seat: number): Socket | null {
    const s = this.seats[seat];
    if (!s) return null;
    if (this.started && s.isBot) return null;
    this.again.delete(seat); // whoever sits here next speaks for themselves
    if (!s.isBot) {
      this.banned.add(s.token);
      if (s.ip) this.bannedIps.add(s.ip);
    }
    if (this.started) {
      const n = this.seats.filter((x) => x?.isBot).length + 1;
      this.seats[seat] = { token: randomUUID(), name: this.uniqueName(`Bot ${n}`, seat), ws: null, connected: true, isBot: true };
      this.away[seat] = false;
    } else this.seats[seat] = null;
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

  /** Seats the server plays: bots, and humans who are away. */
  autoSeats(): number[] {
    return this.seats.flatMap((s, i) => (s && (s.isBot || this.away[i]) ? [i] : []));
  }

  /** a fresh hand: every bank refilled, no decision running */
  newHandClocks(bankMs: number): void {
    this.bank = [bankMs, bankMs, bankMs, bankMs];
    this.bankTotal = bankMs;
    this.pendingSince = [null, null, null, null];
    this.decisionKey = [null, null, null, null];
  }

  /** identifies the decision a seat faces now; it changes after a call, a draw, a kan */
  private decisionOf(): string {
    const h = this.engine!.getState().hand;
    const calls = h.melds.reduce((n, m) => n + m.length, 0);
    const discards = h.discardCount.reduce((n, d) => n + d, 0);
    return `${h.sub}|${h.turn}|${h.claims?.tile.id ?? ''}|${h.drawn?.id ?? ''}|${calls}|${discards}`;
  }

  /**
   * Bring the clocks up to date with the game: a human who now has a decision
   * starts their clock; one whose decision ended pays for the time past the
   * free base out of their bank.
   */
  syncClock(now: number, base = this.clockBase): void {
    this.clockBase = base;
    const playing = this.engine?.getState().phase === 'playing';
    const key = playing ? this.decisionOf() : null;
    for (let i = 0; i < 4; i++) {
      const s = this.seats[i];
      const deciding = playing && !!s && !s.isBot && !this.away[i] && this.engine!.legalActions(i).length > 0;
      const since = this.pendingSince[i] ?? null;
      // a decision that ended (or turned into a new one) pays for its overtime
      if (since !== null && (!deciding || this.decisionKey[i] !== key)) {
        this.bank[i] = Math.max(0, this.bank[i]! - Math.max(0, now - since - base));
        this.pendingSince[i] = null;
        this.decisionKey[i] = null;
      }
      if (deciding && this.pendingSince[i] === null) {
        this.pendingSince[i] = now;
        this.decisionKey[i] = key;
      }
    }
  }

  private deadline(i: number, base: number): number | null {
    const since = this.pendingSince[i] ?? null;
    return since === null ? null : since + base + this.bank[i]!;
  }

  /** the earliest moment some human runs out of time, or null */
  nextDeadline(base: number): number | null {
    const ds = [0, 1, 2, 3].map((i) => this.deadline(i, base)).filter((d): d is number => d !== null);
    return ds.length ? Math.min(...ds) : null;
  }

  /** seats whose time has run out */
  expiredSeats(now: number, base: number): number[] {
    return [0, 1, 2, 3].filter((i) => {
      const d = this.deadline(i, base);
      return d !== null && now >= d;
    });
  }

  /** what each deciding human has left (sent with views) */
  clockInfo(now: number): SeatClock[] {
    const out: SeatClock[] = [];
    for (let i = 0; i < 4; i++) {
      const since = this.pendingSince[i] ?? null;
      if (since === null) continue;
      const elapsed = now - since;
      out.push({
        seat: i,
        base: Math.max(0, this.clockBase - elapsed),
        bank: Math.max(0, this.bank[i]! - Math.max(0, elapsed - this.clockBase)),
        full: this.clockBase,
        total: this.bankTotal,
        since: since,
      });
    }
    return out;
  }

  /**
   * Time ran out for a seat: play the safe move (pass a call; discard the drawn
   * tile, or the last tile after a call). Returns whether a move was made.
   * After `awayAfter` timeouts in a row the seat goes to the bot.
   */
  timeOut(seat: number, awayAfter: number): boolean {
    if (!this.engine) return false;
    const legal = this.engine.legalActions(seat);
    if (!legal.length) return false;
    const pass = legal.find((a) => a.type === 'pass');
    const discards = legal.filter((a): a is Extract<Action, { type: 'discard' }> => a.type === 'discard');
    const h = this.engine.getState().hand;
    const drawn = h.drawn;
    // after a call there's no drawn tile: give up the last tile, but never a red five
    const red = (id: number) => h.hands[seat]!.find((t) => t.id === id)?.red;
    const discard =
      discards.find((d) => d.tileId === drawn?.id) ?? [...discards].reverse().find((d) => !red(d.tileId)) ?? discards[discards.length - 1];
    const move: Action | undefined = pass ?? (discard && { type: 'discard', seat, tileId: discard.tileId });
    if (!move || this.applyAction(seat, move)) return false;
    this.bank[seat] = 0;
    this.pendingSince[seat] = null;
    this.timeouts[seat]! += 1;
    if (this.timeouts[seat]! >= awayAfter) this.away[seat] = true;
    return true;
  }

  /** mark a seat away (bot plays) or back; returns whether anything changed */
  setAway(seat: number, away: boolean): boolean {
    if (this.away[seat] === away) return false;
    this.away[seat] = away;
    this.pendingSince[seat] = null;
    if (!away) this.timeouts[seat] = 0;
    return true;
  }

  /** a socket closed: returns the seat it held (if any) */
  disconnect(ws: Socket): number | null {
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

  /**
   * A seat reacts. Over its rate it is dropped. During a claim window it is
   * held until the window closes: reacting (or not) while others decide would
   * show who can call the tile. Otherwise it goes to everyone else at once.
   */
  react(seat: number, r: number, now = Date.now()): 'sent' | 'held' | 'dropped' {
    if (!this.started || !this.engine) return 'dropped';
    if (!takeReact(this.reactBuckets[seat]!, now)) return 'dropped';
    if (this.inClaim()) {
      this.heldReacts.push({ seat, r });
      return 'held';
    }
    this.sendReact(seat, r);
    return 'sent';
  }

  /** after a change: release the reacts held through a claim window that has closed */
  flushReacts(): void {
    if (!this.heldReacts.length || this.inClaim()) return;
    const held = this.heldReacts;
    this.heldReacts = [];
    for (const h of held) this.sendReact(h.seat, h.r);
  }

  private inClaim(): boolean {
    const st = this.engine?.getState();
    return st?.phase === 'playing' && st.hand.sub === 'claim';
  }

  private sendReact(seat: number, r: number): void {
    for (let i = 0; i < 4; i++) if (i !== seat) this.send(i, { t: 'react', seat, r });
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
      clock: this.clockPreset,
      ...(this.locked ? { locked: true } : {}),
      ...(this.coach ? { coach: true } : {}),
      ...(this.session.games ? { session: { games: this.session.games, totals: [...this.session.totals] } } : {}),
      ...(this.again.size ? { again: [...this.again] } : {}),
    };
  }

  /** the game as it can be replayed: it shows every hand, so only for a finished one */
  record(): GameRecord {
    return { seed: this.seed, rules: this.rules, actions: this.actionLog, names: this.names() };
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
      clock: this.clockPreset,
      locked: this.locked,
      coach: this.coach,
      history: this.history,
      ended: this.ended,
      session: this.session,
      banned: [...this.banned],
    };
  }

  /** Rebuild a table from a snapshot: seats present but disconnected until they reconnect. */
  static restore(snap: TableSnapshot): Table {
    const t = new Table(snap.id, snap.rules);
    t.seed = snap.seed;
    t.rules = snap.rules;
    t.hostToken = snap.hostToken;
    t.actionLog = snap.actionLog;
    t.clockPreset = snap.clock ?? 'normal';
    t.locked = !!snap.locked;
    t.coach = !!snap.coach;
    t.history = snap.history ?? [];
    t.ended = snap.ended ?? null;
    if (snap.session) t.session = snap.session;
    t.banned = new Set(snap.banned);
    t.seats = snap.seats.map((s) =>
      s
        ? { token: s.token, name: s.name, ws: null, connected: !!s.isBot, ...(s.isBot ? { isBot: true } : {}) }
        : null,
    );
    if (snap.started) {
      t.engine = GameEngine.replay(snap.seed, snap.rules, snap.actionLog, { lenient: true }); // validated when played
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

  /**
   * The view message for one seat. Clocks are public on someone's turn, but in
   * a claim window only your own: who is on the clock there would reveal who
   * can call (or ron) the tile.
   */
  viewMsg(seat: number, now = Date.now()): ServerMsg {
    const all = this.clockInfo(now);
    const claim = this.engine!.getState().hand.sub === 'claim';
    return {
      t: 'view',
      view: this.engine!.publicView(seat, this.names()),
      // no timer: no clocks to show
      clocks: this.clockPreset === 'off' ? [] : claim ? all.filter((c) => c.seat === seat) : all,
      away: this.away.flatMap((a, i) => (a ? [i] : [])),
      ...(this.engine!.getState().phase !== 'playing' ? { history: this.history } : {}),
      ...(this.engine!.getState().phase === 'game_end' ? { ended: this.endedGame() } : {}),
    };
  }

  broadcastViews(): void {
    if (!this.engine) return;
    const now = Date.now();
    for (let i = 0; i < 4; i++) {
      if (this.seats[i]?.connected) this.send(i, this.viewMsg(i, now));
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
