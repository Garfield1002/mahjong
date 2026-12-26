/** Wire protocol shared by server and client. */

import type { Action, PlayerView, GameEvent, RuleConfig } from '@mahjong/engine';

/** the turn clock: normal, relaxed (3x), or off (no timer: a table of friends, a stream) */
export type ClockPreset = 'normal' | 'relaxed' | 'off';
export type { Action, PlayerView, GameEvent, RuleConfig };

export interface LobbyPlayer {
  seat: number;
  name: string;
  connected: boolean;
  bot?: boolean;
}

export interface LobbyState {
  table: string;
  players: LobbyPlayer[];
  host: number;
  started: boolean;
  rules: RuleConfig;
  /** turn clock preset */
  clock?: ClockPreset;
  /** the host locked the table: nobody new can sit down */
  locked?: boolean;
  /** a learning table: tile labels and a Hint for everyone */
  coach?: boolean;
  /** finished games at this table and each seat's running total */
  session?: { games: number; totals: number[] };
  /** after the final standings: seats that pressed Play again (it waits for everyone connected) */
  again?: number[];
}

// ---- client -> server ----

export interface JoinMsg {
  t: 'join';
  table: string;
  name: string;
  token?: string;
  /** the seat this player had before a server restart, if any (best effort) */
  seat?: number;
}
export interface StartMsg {
  t: 'start';
}
export interface RulesMsg {
  t: 'rules';
  rules: Partial<RuleConfig>;
}
export interface ActionMsg {
  t: 'action';
  action: Action;
}
export interface NextMsg {
  t: 'next';
}
export interface AddBotMsg {
  t: 'addbot';
}
export interface PingMsg {
  t: 'ping';
}
/** "I'm back": take your seat back from the bot that played it while you were away */
export interface BackMsg {
  t: 'back';
}
/** host-only, before start: the turn clock preset */
export interface ClockMsg {
  t: 'clock';
  preset: ClockPreset;
}
/** after the final standings: ready to play again at this table, same seats (starts once everyone is) */
export interface RematchMsg {
  t: 'rematch';
}
/** host-only: remove the player in a seat (in a game, a bot takes it) */
export interface KickMsg {
  t: 'kick';
  seat: number;
}
/** host-only, before start: a learning table (tile labels, a Hint) */
export interface CoachMsg {
  t: 'coach';
  on: boolean;
}
/** host-only, any time: lock or open the table to newcomers */
export interface LockMsg {
  t: 'lock';
  on: boolean;
}

/** a react stamp sent to the table (an index into REACTS) */
export interface ReactMsg {
  t: 'react';
  r: number;
}

/** after the final standings: the game's record, for the replay and the log */
export interface AskRecordMsg {
  t: 'record';
}

export type ClientMsg = AskRecordMsg | JoinMsg | StartMsg | RulesMsg | ActionMsg | NextMsg | AddBotMsg | PingMsg | KickMsg | BackMsg | ClockMsg | RematchMsg | ReactMsg | LockMsg | CoachMsg;

// ---- server -> client ----

export interface JoinedMsg {
  t: 'joined';
  seat: number;
  token: string;
  table: string;
  /** build id of the client the server is serving; a stale client reloads */
  build?: string;
  /** joined a running game in a seat someone else had: whose (a bot, or your own on another device) */
  replaced?: string;
}
export interface LobbyMsg {
  t: 'lobby';
  lobby: LobbyState;
}
/** one finished hand, for the game's history */
export interface HandSummary {
  /** round wind (27 E, 28 S, 29 W), hand number, honba */
  wind: number;
  kyoku: number;
  honba: number;
  type: 'win' | 'draw' | 'abort';
  wins: { seat: number; from: number; tsumo: boolean; han: number; fu: number; points: number; limit: string; yakuman: number }[];
  /** exhaustive draw: who was tenpai; nagashi mangan seats */
  tenpai?: number[];
  nagashi?: number[];
  deltas: number[];
  /** the scores after it (absent from an older host) */
  scores?: number[];
}

/** a seat that is deciding right now, and how long it has left (ms, as sent) */
export interface SeatClock {
  seat: number;
  /** free time left for this decision */
  base: number;
  /** then the per-hand bank */
  bank: number;
  /** the free time per decision, and the bank this hand started with (to draw bars to scale) */
  full: number;
  total: number;
  /** server time the decision started: identifies the decision (bars restart only for a new one) */
  since: number;
}
export interface ViewMsg {
  t: 'view';
  view: PlayerView;
  /** humans currently on the clock */
  clocks?: SeatClock[];
  /** seats a bot is playing because their player is away */
  away?: number[];
  /** every finished hand so far (sent between hands and at the end) */
  history?: HandSummary[];
  /** a finished game: its own id, and who sat where as it ended (seats may change hands after) */
  ended?: EndedGame;
}
export interface EndedGame {
  id: string;
  seats: { name: string; bot?: boolean }[];
}
export interface EventMsg {
  t: 'event';
  event: GameEvent;
}
export interface ErrorMsg {
  t: 'error';
  msg: string;
}
export interface PongMsg {
  t: 'pong';
}

/**
 * The server is ending this connection's place at the table:
 * - update: the server is restarting for a deploy (the table is lost)
 * - kicked: the host removed this player
 * - full: the table has no free seat (or the game started without them)
 * - seated: a player at this table already goes by that name
 * - locked: the host locked the table
 * - elsewhere: this seat is now played from another tab or device
 */
export interface ClosedMsg {
  t: 'closed';
  reason: 'update' | 'kicked' | 'full' | 'seated' | 'locked' | 'elsewhere';
}

/** another player's react (never echoed to the sender, who shows their own at once) */
export interface ReactedMsg {
  t: 'react';
  seat: number;
  r: number;
}

/** a finished game: the engine rebuilds every move from it */
export interface GameRecord {
  seed: string;
  rules: Partial<RuleConfig>;
  actions: Action[];
  names: string[];
}
export interface RecordMsg {
  t: 'record';
  record: GameRecord;
}

export type ServerMsg = RecordMsg | JoinedMsg | LobbyMsg | ViewMsg | EventMsg | ErrorMsg | PongMsg | ClosedMsg | ReactedMsg;

/** the react stamps, in flick order: up, right, down, left */
export const REACTS = ['love', 'laugh', 'shocked', 'angry'] as const;
export type React = (typeof REACTS)[number];

/**
 * How often a seat may react: a bucket of REACT_BURST that refills one every
 * REACT_EVERY_MS. The server enforces it and the client mirrors it, so a react
 * you see go out is one the others get.
 */
export const REACT_BURST = 3;
export const REACT_EVERY_MS = 1500;
export interface Bucket {
  tokens: number;
  at: number;
}
export const newBucket = (now = 0): Bucket => ({ tokens: REACT_BURST, at: now });
/** take one react from the bucket if there is one (mutates it) */
export function takeReact(b: Bucket, now: number): boolean {
  b.tokens = Math.min(REACT_BURST, b.tokens + Math.max(0, now - b.at) / REACT_EVERY_MS);
  b.at = now;
  if (b.tokens < 1) return false;
  b.tokens -= 1;
  return true;
}

/** limits enforced by the server (the client mirrors them) */
export const LIMITS = {
  /** bytes per WebSocket message */
  maxPayload: 16 * 1024,
  /** characters in a player name */
  name: 16,
  /** table ids: lowercase letters and digits */
  tableId: /^[a-z0-9]{3,24}$/,
};

export const WS_PATH = '/ws';
