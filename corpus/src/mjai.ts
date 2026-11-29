/**
 * mjai event types (the subset we consume) + helpers.
 *
 * mjai is a line-delimited JSON event protocol. The `NikkeTryHard/tenhou-to-mjai`
 * dataset (CC BY 4.0, Houou room) emits one game as a sequence of these events.
 * We only model the fields the replayer needs; everything else is ignored.
 */

import { parseMjaiTile } from '@mahjong/engine';

export interface MjaiBase {
  type: string;
  [k: string]: unknown;
}

export interface StartKyoku {
  type: 'start_kyoku';
  bakaze: string; // "E" | "S" | "1z" ...
  dora_marker: string;
  kyoku: number;
  honba: number;
  kyotaku: number;
  oya: number;
  scores: number[];
  tehais: string[][]; // 4 x 13
}

export interface Tsumo {
  type: 'tsumo';
  actor: number;
  pai: string;
}

export interface Dahai {
  type: 'dahai';
  actor: number;
  pai: string;
  tsumogiri?: boolean;
}

export interface CallEvent {
  type: 'chi' | 'pon' | 'daiminkan' | 'ankan' | 'kakan';
  actor: number;
  target?: number;
  pai?: string;
  consumed: string[];
}

export interface Reach {
  type: 'reach' | 'reach_accepted';
  actor: number;
}

export interface Dora {
  type: 'dora';
  dora_marker: string;
}

export interface Hora {
  type: 'hora';
  actor: number;
  target: number;
  pai: string;
  uradora_markers?: string[];
  /** scoring fields present in tenhou-derived logs (names vary across converters) */
  fu?: number;
  fan?: number;
  han?: number;
  yakus?: Array<[string, number]> | string[];
  hora_points?: number;
  deltas?: number[];
  sc?: number[];
}

export type MjaiEvent =
  | StartKyoku
  | Tsumo
  | Dahai
  | CallEvent
  | Reach
  | Dora
  | Hora
  | MjaiBase;

/** Map an mjai wind string to a kind (27..30). Accepts "E/S/W/N" or "1z".."4z". */
export function windKind(s: string): number {
  const named: Record<string, number> = { E: 27, S: 28, W: 29, N: 30 };
  if (s in named) return named[s]!;
  return parseMjaiTile(s).kind;
}

export function tileKind(s: string): number {
  return parseMjaiTile(s).kind;
}

export function tileRed(s: string): boolean {
  return parseMjaiTile(s).red;
}

/** Parse one .mjai.jsonl document into an array of games (each a MjaiEvent[]). */
export function parseGames(text: string): MjaiEvent[][] {
  const games: MjaiEvent[][] = [];
  let current: MjaiEvent[] = [];
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    const ev = JSON.parse(t) as MjaiEvent;
    if (ev.type === 'start_game') {
      if (current.length) games.push(current);
      current = [ev];
    } else {
      current.push(ev);
      if (ev.type === 'end_game') {
        games.push(current);
        current = [];
      }
    }
  }
  if (current.length) games.push(current);
  return games;
}
