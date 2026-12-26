/**
 * The people you usually play with: every finished game with at least two of
 * them, online or at a real table, kept on this device. Ratings aren't stored:
 * they come from playing the games over in order, so a corrected or deleted
 * game corrects every rating after it.
 *
 * A player is their name (case and spacing aside). There are no accounts.
 */
import { derived, writable } from 'svelte/store';

export interface PlayedSeat {
  name: string;
  score: number;
  /** in thousands, uma included */
  final: number;
  /** a bot, or a seat nobody named: it has no rating and gives none */
  guest?: boolean;
}
export interface Played {
  id: string;
  /** when it ended (ISO date) */
  at: string;
  where: 'online' | 'table';
  /** 1st to last */
  seats: PlayedSeat[];
}

export const START = 1500;
/** with four even players: +20, +7, −7, −20 */
const K = 40;

export const keyOf = (name: string): string => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const UNNAMED = new Set(['', 'east', 'south', 'west', 'north']);

export interface Player {
  key: string;
  /** as last written */
  name: string;
  elo: number;
  peak: number;
  games: number;
  places: number[];
  /** sum of final points */
  points: number;
  /** after each game of the list (null before their first one) */
  elos: (number | null)[];
  totals: (number | null)[];
  /** games finished ahead of and behind each other player */
  against: Map<string, { ahead: number; behind: number }>;
}
export interface Ratings {
  /** highest first */
  players: Player[];
  /** oldest first */
  games: Played[];
  /** game id → player key → rating after it, and what it changed */
  change: Map<string, Map<string, { elo: number; by: number }>>;
}

/** the seats that count: named, no bot, and a name used once */
function rated(g: Played): { key: string; seat: PlayedSeat; place: number }[] {
  const all = g.seats.map((seat, i) => ({ key: keyOf(seat.name), seat, place: i })).filter((s) => !s.seat.guest && !UNNAMED.has(s.key));
  return all.filter((s) => all.every((o) => o === s || o.key !== s.key));
}
export const counts = (g: Played): boolean => rated(g).length >= 2;

/** Elo for a table: each pair of players is a match, won by whoever placed higher */
export function rate(list: Played[]): Ratings {
  const games = list.filter(counts).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const by = new Map<string, Player>();
  const change: Ratings['change'] = new Map();
  games.forEach((g, n) => {
    const here = rated(g).map((s) => {
      let p = by.get(s.key);
      if (!p) by.set(s.key, (p = { key: s.key, name: s.seat.name, elo: START, peak: START, games: 0, places: [0, 0, 0, 0], points: 0, elos: Array(n).fill(null), totals: Array(n).fill(null), against: new Map() }));
      return { ...s, p, was: p.elo };
    });
    const moved = new Map<string, { elo: number; by: number }>();
    for (const a of here) {
      let sum = 0;
      for (const b of here) {
        if (a === b) continue;
        const won = a.place < b.place;
        sum += (won ? 1 : 0) - 1 / (1 + 10 ** ((b.was - a.was) / 400));
        const vs = a.p.against.get(b.key) ?? { ahead: 0, behind: 0 };
        if (won) vs.ahead++;
        else vs.behind++;
        a.p.against.set(b.key, vs);
      }
      a.p.elo = a.was + (K / 3) * sum;
      a.p.peak = Math.max(a.p.peak, a.p.elo);
      a.p.name = a.seat.name.trim();
      a.p.games++;
      a.p.places[a.place]!++;
      a.p.points = Math.round((a.p.points + a.seat.final) * 10) / 10;
      moved.set(a.key, { elo: Math.round(a.p.elo), by: Math.round(a.p.elo) - Math.round(a.was) });
    }
    change.set(g.id, moved);
    for (const p of by.values()) (p.elos.push(p.elo), p.totals.push(p.points));
  });
  return { players: [...by.values()].sort((a, b) => b.elo - a.elo), games, change };
}

// ---- kept on this device ----

const KEY = 'mahjong.games';
function load(): Played[] {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(l) ? l.filter((g) => g && typeof g.id === 'string' && typeof g.at === 'string' && Array.isArray(g.seats) && g.seats.every((s: PlayedSeat) => typeof s?.name === 'string')) : [];
  } catch {
    return [];
  }
}
export const played = writable<Played[]>(load());
export const ratings = derived(played, rate);
// another tab finished a game
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => e.key === KEY && played.set(load()));

/** change the list as it is in storage now: another tab may have added to it */
function update(f: (l: Played[]) => Played[]): void {
  const was = load();
  const next = f(was);
  if (next === was) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* no storage: kept as long as the page */
  }
  played.set(next);
}

/** add a finished game, or correct it: it keeps its date */
export function keepGame(g: Omit<Played, 'at'>, at = new Date().toISOString()): void {
  if (deleted().includes(g.id)) return;
  update((l) => {
    const old = l.find((x) => x.id === g.id);
    const now: Played = { ...g, at: old?.at ?? at };
    if (!counts(now)) return old ? l.filter((x) => x !== old) : l;
    if (!old) return [...l, now];
    return JSON.stringify(old.seats) === JSON.stringify(now.seats) ? l : l.map((x) => (x === old ? now : x));
  });
}
export const dropGame = (id: string): void => update((l) => (l.some((g) => g.id === id) ? l.filter((g) => g.id !== id) : l));
// a game deleted by hand stays deleted, whatever later happens to it
const DELETED = 'mahjong.games.deleted';
function deleted(): string[] {
  try {
    const l = JSON.parse(localStorage.getItem(DELETED) ?? '[]');
    return Array.isArray(l) ? l : [];
  } catch {
    return [];
  }
}
function setDeleted(l: string[]): void {
  try {
    localStorage.setItem(DELETED, JSON.stringify(l.slice(-200)));
  } catch {
    /* no storage */
  }
}
export function deleteGame(id: string): void {
  setDeleted([...deleted(), id]);
  dropGame(id);
}
/** put a deleted game back, at its own date */
export const restoreGame = (g: Played): void => (setDeleted(deleted().filter((id) => id !== g.id)), update((l) => (l.some((x) => x.id === g.id) ? l : [...l, g])));

/** names seen before, the latest first */
export const knownNames = (l: Played[]): string[] => {
  const out = new Map<string, string>();
  for (const g of [...l].sort((a, b) => (a.at < b.at ? 1 : -1))) for (const s of rated(g)) if (!out.has(s.key)) out.set(s.key, s.seat.name.trim());
  return [...out.values()];
};
