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
}

// ---- client -> server ----

export interface JoinMsg {
  t: 'join';
  table: string;
  name: string;
  token?: string;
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

export type ClientMsg = JoinMsg | StartMsg | RulesMsg | ActionMsg | NextMsg | AddBotMsg | PingMsg;

// ---- server -> client ----

export interface JoinedMsg {
  t: 'joined';
  seat: number;
  token: string;
  table: string;
}
export interface LobbyMsg {
  t: 'lobby';
  lobby: LobbyState;
}
export interface ViewMsg {
  t: 'view';
  view: PlayerView;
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

export type ServerMsg = JoinedMsg | LobbyMsg | ViewMsg | EventMsg | ErrorMsg | PongMsg;

export const WS_PATH = '/ws';
