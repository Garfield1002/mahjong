/**
 * Your record on this device: every finished game you played, kept in the
 * browser (no accounts, nothing sent anywhere). Placements, points, how often
 * you win and deal in, and your best hand.
 */
import { writable } from 'svelte/store';
import type { HandSummary } from '@mahjong/shared';
import type { Standing } from '@mahjong/engine';

export interface Best {
  points: number;
  han: number;
  fu: number;
  limit: string;
  yakuman: number;
  /** when (ISO date) */
  at: string;
}

export interface Record {
  games: number;
  /** finishes in 1st..4th */
  places: [number, number, number, number];
  /** sum of final points (uma included) */
  points: number;
  hands: number;
  wins: number;
  dealIns: number;
  /** sum of the points of your wins (before honba and sticks) */
  winPoints: number;
  best: Best | null;
  /** ids of games already counted (so a reload never counts one twice) */
  seen: string[];
}

const KEY = 'mahjong.stats';
const empty = (): Record => ({ games: 0, places: [0, 0, 0, 0], points: 0, hands: 0, wins: 0, dealIns: 0, winPoints: 0, best: null, seen: [] });

function load(): Record {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    return raw ? { ...empty(), ...(JSON.parse(raw) as Partial<Record>) } : empty();
  } catch {
    return empty();
  }
}

export const stats = writable<Record>(load());

/** what one finished game adds to a record (pure: the store wrapper is below) */
export function addGame(r: Record, id: string, you: number, standings: Standing[], history: HandSummary[], at = new Date().toISOString()): Record {
  if (r.seen.includes(id)) return r;
  const me = standings.find((s) => s.seat === you);
  if (!me) return r;
  const out: Record = { ...r, places: [...r.places] as Record['places'], seen: [...r.seen, id].slice(-200) };
  out.games++;
  out.places[me.placement - 1]!++;
  out.points = Math.round((out.points + me.finalPoints) * 10) / 10;
  for (const h of history) {
    out.hands++;
    for (const w of h.wins) {
      if (w.seat === you) {
        out.wins++;
        out.winPoints += w.points;
        const better = !out.best || w.yakuman > out.best.yakuman || (w.yakuman === out.best.yakuman && w.points > out.best.points);
        if (better) out.best = { points: w.points, han: w.han, fu: w.fu, limit: w.limit, yakuman: w.yakuman, at };
      } else if (!w.tsumo && w.from === you) {
        out.dealIns++;
      }
    }
  }
  return out;
}

/** count a finished game once, and keep it on this device */
export function recordGame(id: string, you: number, standings: Standing[], history: HandSummary[]): void {
  stats.update((r) => {
    const next = addGame(r, id, you, standings, history);
    if (next !== r) {
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* storage full or blocked: the record just isn't kept */
      }
    }
    return next;
  });
}

/** the figures shown: average placement, win and deal-in rates, average win */
export function summary(r: Record) {
  const avgPlace = r.games ? r.places.reduce((a, n, i) => a + n * (i + 1), 0) / r.games : 0;
  return {
    avgPlace,
    winRate: r.hands ? r.wins / r.hands : 0,
    dealInRate: r.hands ? r.dealIns / r.hands : 0,
    avgWin: r.wins ? Math.round(r.winPoints / r.wins / 100) * 100 : 0,
  };
}
