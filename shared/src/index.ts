/** Wire protocol shared by server and client. */

import type { Action, PlayerView, GameEvent, RuleConfig } from '@mahjong/engine';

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
  clock?: 'normal' | 'relaxed';
  /** finished games at this table and each seat's running total */
  session?: { games: number; totals: number[] };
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
  preset: 'normal' | 'relaxed';
}
/** after the final standings: play again at this table, same seats */
export interface RematchMsg {
  t: 'rematch';
}
/** host-only, before start: remove the player in a seat */
export interface KickMsg {
  t: 'kick';
  seat: number;
}

export type ClientMsg = JoinMsg | StartMsg | RulesMsg | ActionMsg | NextMsg | AddBotMsg | PingMsg | KickMsg | BackMsg | ClockMsg | RematchMsg;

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
 */
export interface ClosedMsg {
  t: 'closed';
  reason: 'update' | 'kicked' | 'full' | 'seated';
}

export type ServerMsg = JoinedMsg | LobbyMsg | ViewMsg | EventMsg | ErrorMsg | PongMsg | ClosedMsg;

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
