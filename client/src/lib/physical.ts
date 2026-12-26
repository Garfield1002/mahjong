/**
 * The score of a game played with real tiles. Only what happened is kept: the
 * players, the rules and each round. Winds, honba, sticks and scores all come
 * from replaying the rounds, so a corrected round corrects everything after it.
 */
import { limitLabel, paymentsFor, type HandValue } from '@mahjong/engine';
import { newTile, readHand, scoreRow, type RowTile, type Situation } from './scan/hand';

export const SEATS = [0, 1, 2, 3] as const;

export interface Rules {
  length: 'tonpuusen' | 'hanchan';
  start: number;
  uma: [number, number];
  /** the game ends when someone is below 0 */
  bust: boolean;
}

/** tiles from the scorer, kept so that the hand can be opened and scored again */
export interface SavedHand {
  hand: RowTile[];
  dora: RowTile[];
  ura: RowTile[];
  /** where the winning tile is in the row, if someone chose it */
  win: number | null;
  s: Situation;
}

export interface Win extends HandValue {
  seat: number;
  hand?: SavedHand;
}

export type RoundType = 'win' | 'draw' | 'abort' | 'chombo' | 'adjust';

/** One entry of the game. Fields its type doesn't use stay empty. */
export interface Round {
  type: RoundType;
  /** who declared riichi */
  riichi: number[];
  /** win: the discarder, null for a tsumo */
  from: number | null;
  wins: Win[];
  /** draw */
  tenpai: number[];
  nagashi: number[];
  /** chombo: who */
  seat: number;
  /** adjust: points given and taken by hand */
  deltas: number[];
}

export interface Game {
  /** which game it is, among those finished */
  id: string;
  names: string[];
  rules: Rules;
  rounds: Round[];
  /** riichi declared in the hand being played */
  riichi: number[];
  /** ended by hand */
  ended: boolean;
  /** the players went on past the end: only they end it now */
  goOn: boolean;
}

export interface Pos {
  /** 27 East .. 30 North */
  wind: number;
  kyoku: number;
  dealer: number;
  honba: number;
  sticks: number;
  scores: number[];
}

export interface Scored extends HandValue {
  seat: number;
  /** the hand's own points, honba and sticks apart */
  points: number;
  limit: string;
  /** its tiles have no yaku as things stand: the value is the one last known */
  noYaku: boolean;
}

export interface Step {
  before: Pos;
  round: Round;
  wins: Scored[];
  /** what the round changed, riichi sticks included */
  deltas: number[];
}

export const newRound = (type: RoundType, more: Partial<Round> = {}): Round => ({ type, riichi: [], from: null, wins: [], tenpai: [], nagashi: [], seat: 0, deltas: [0, 0, 0, 0], ...more });
const newId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
export const newGame = (names: string[], rules: Rules): Game => ({ id: newId(), names, rules, rounds: [], riichi: [], ended: false, goOn: false });
export const DEFAULTS: Rules = { length: 'hanchan', start: 25000, uma: [20, 10], bust: true };

export const seatWind = (seat: number, dealer: number): number => 27 + ((seat - dealer + 4) % 4);

// ---- hands from the scorer ----

export const pack = (r: { hand: RowTile[]; dora: RowTile[]; ura: RowTile[] }, winId: number | null, s: Situation): SavedHand => {
  const win = r.hand.findIndex((t) => t.id === winId);
  return { hand: r.hand, dora: r.dora, ura: r.ura, win: win < 0 ? null : win, s };
};
/** with fresh ids: a stored one may be in use by now */
export function unpack(h: SavedHand) {
  const fresh = (l: RowTile[]) => l.map((t) => newTile(t.kind, t.red, { side: t.side, back: t.back, sure: t.sure, gap: t.gap }));
  const hand = fresh(h.hand);
  return { hand, dora: fresh(h.dora), ura: fresh(h.ura), winId: h.win === null ? null : (hand[h.win]?.id ?? null) };
}
/** the value of a scanned hand in this seat and round; null when it doesn't score there */
export function valueOf(h: SavedHand, at: Partial<Situation>): (HandValue & { yaku: string[] }) | null {
  const { hand, dora, ura, winId } = unpack(h);
  const { score } = scoreRow(hand, winId, dora, ura, { ...h.s, honba: 0, sticks: 0, ...at });
  return score && { han: score.han, fu: score.fu, yakuman: score.yakuman, yaku: score.yaku.map((y) => y.name) };
}

/** A win's tiles as the round stands now: the table says who sits where, how it was won and who declared riichi. */
export function valueIn(w: Win, r: Round, p: Pos) {
  if (!w.hand) return null;
  const { s } = w.hand;
  const tsumo = r.from === null;
  // after a kan or on the first draw means something else, or nothing, once ron and tsumo change over
  const how = tsumo === s.tsumo ? {} : { kan: false, first: false };
  return valueOf(w.hand, { tsumo, ...how, seat: seatWind(w.seat, p.dealer), round: p.wind, riichi: !r.riichi.includes(w.seat) ? 0 : s.riichi === 2 ? 2 : 1 });
}

/** a scanned hand to lay out: its winning tile last, a closed kan face up */
export function tilesOf(h: SavedHand): { kind: number; red: boolean; win?: boolean }[] {
  const { hand, winId } = unpack(h);
  const read = readHand(hand, winId);
  const kan = (i: number) => read.groups.find((g) => g.type === 'ankan' && i >= g.at && i < g.at + g.n);
  const tiles = hand.map((t, i) => ({ kind: kan(i)?.low ?? t.kind, red: t.red }));
  const win = read.win === null ? [] : tiles.splice(read.win, 1).map((t) => ({ ...t, win: true }));
  return [...tiles, ...win];
}

/** the fu a hand of so many han can have */
export const fuFor = (han: number, tsumo: boolean): number[] =>
  [20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110].filter((f) => (f === 20 ? tsumo && han >= 2 : f === 25 ? han >= (tsumo ? 3 : 2) : f === 110 ? !(tsumo && han === 1) : true));

// ---- one round ----

/** what's missing before a round can count, '' when nothing */
export function missing(r: Round): string {
  if (r.type === 'win') {
    if (!r.wins.length) return 'No winner';
    if (r.wins.some((w) => !w.han && !w.yakuman)) return 'No score yet';
    if (r.wins.some((w) => w.seat === r.from)) return 'Ron from the winner';
  }
  if (r.type === 'adjust' && r.deltas.every((d) => !d)) return 'No change';
  return '';
}

function settle(r: Round, p: Pos): { wins: Scored[]; deltas: number[]; sticks: number } {
  const deltas = [0, 0, 0, 0];
  const pay = (from: number, to: number, n: number) => ((deltas[from]! -= n), (deltas[to]! += n));
  if (r.type === 'adjust') return { wins: [], deltas: SEATS.map((s) => r.deltas[s] ?? 0), sticks: p.sticks };
  if (r.type === 'chombo') {
    // a mangan tsumo the other way round; the hand is played again, its riichi sticks go back
    for (const o of SEATS) if (o !== r.seat) pay(r.seat, o, o === p.dealer || r.seat === p.dealer ? 4000 : 2000);
    return { wins: [], deltas, sticks: p.sticks };
  }
  let sticks = p.sticks + r.riichi.length;
  for (const s of r.riichi) deltas[s]! -= 1000;
  const wins: Scored[] = [];
  if (r.type === 'win') {
    // honba and sticks go to the winner next after the discarder
    const turn = (w: Win) => (r.from === null ? 0 : (w.seat - r.from + 4) % 4);
    [...r.wins].sort((a, b) => turn(a) - turn(b)).forEach((w, i) => {
      const dealer = w.seat === p.dealer;
      const tsumo = r.from === null;
      const read = valueIn(w, r, p);
      const v = read ?? w;
      const due = paymentsFor(v, dealer, tsumo);
      const honba = i === 0 ? p.honba : 0;
      let points = 0;
      for (const o of tsumo ? SEATS.filter((s) => s !== w.seat) : [r.from!]) {
        const n = due.ron ?? (o === p.dealer ? due.tsumoDealer! : due.tsumoEach!);
        points += n;
        pay(o, w.seat, n + honba * (tsumo ? 100 : 300));
      }
      if (i === 0) deltas[w.seat]! += sticks * 1000;
      wins.push({ seat: w.seat, han: v.han, fu: v.fu, yakuman: v.yakuman, points, limit: limitLabel(v), noYaku: !!w.hand && !read });
    });
    if (wins.length) sticks = 0;
  } else if (r.type === 'draw') {
    for (const s of r.nagashi) for (const o of SEATS) if (o !== s) pay(o, s, s === p.dealer || o === p.dealer ? 4000 : 2000);
    const t = r.tenpai.length;
    if (!r.nagashi.length && t > 0 && t < 4) for (const s of SEATS) deltas[s]! += r.tenpai.includes(s) ? 3000 / t : -3000 / (4 - t);
  }
  return { wins, deltas, sticks };
}

/** the hand is played again with the same dealer */
function dealerStays(r: Round, p: Pos): boolean {
  if (r.type === 'win') return r.wins.some((w) => w.seat === p.dealer);
  return r.type === 'draw' ? r.tenpai.includes(p.dealer) : true;
}

function next(p: Pos, r: Round, deltas: number[], sticks: number): Pos {
  const scores = p.scores.map((v, s) => v + deltas[s]!);
  if (r.type === 'adjust' || r.type === 'chombo') return { ...p, scores };
  const stays = dealerStays(r, p);
  const honba = r.type === 'win' && !stays ? 0 : p.honba + 1;
  if (stays) return { ...p, scores, sticks, honba };
  const last = p.kyoku === 4;
  return { scores, sticks, honba, dealer: (p.dealer + 1) % 4, kyoku: last ? 1 : p.kyoku + 1, wind: last ? 27 + ((p.wind - 26) % 4) : p.wind };
}

// ---- the game ----

/** highest first; ties go to the seat nearer the first dealer */
export const ranking = (scores: number[]): number[] => [...SEATS].sort((a, b) => scores[b]! - scores[a]! || a - b);

/** Tenhou's end of a match (a bust apart), as the online game plays it (engine: matchEnds) */
function ends(g: Game, p: Pos, r: Round, now: Pos, already: boolean): boolean {
  if (r.type === 'adjust' || r.type === 'chombo') return already; // neither ends a hand
  const last = g.rules.length === 'hanchan' ? 28 : 27;
  if (p.wind < last || (p.wind === last && p.kyoku < 4)) return false;
  if (dealerStays(r, p)) return r.type !== 'abort' && ranking(now.scores)[0] === p.dealer && now.scores[p.dealer]! >= 30000;
  return now.scores.some((v) => v >= 30000) || (p.wind > last && p.kyoku === 4);
}

export function play(g: Game): { steps: Step[]; now: Pos; over: boolean } {
  let now: Pos = { wind: 27, kyoku: 1, dealer: 0, honba: 0, sticks: 0, scores: SEATS.map(() => g.rules.start) };
  let done = false;
  const steps = g.rounds.map((round): Step => {
    const before = now;
    const { wins, deltas, sticks } = settle(round, before);
    now = next(before, round, deltas, sticks);
    done = ends(g, before, round, now, done);
    return { before, round, wins, deltas };
  });
  // a bust lasts only as long as the score does: points put right undo it
  const over = done || (g.rules.bust && now.scores.some((v) => v < 0));
  return { steps, now, over: g.ended || (over && !g.goOn) };
}

export interface Place {
  seat: number;
  score: number;
  /** in thousands, uma and oka included */
  final: number;
}
export function standings(g: Game, now: Pos): Place[] {
  const order = ranking(now.scores);
  const [a, b] = g.rules.uma;
  const uma = [a, b, -b, -a];
  // what each paid in for a 30 000 return goes to first
  const oka = ((30000 - g.rules.start) * 4) / 1000;
  return order.map((seat, i) => {
    const score = now.scores[seat]! + (i ? 0 : now.sticks * 1000); // sticks left over go to first
    return { seat, score, final: (score - 30000) / 1000 + uma[i]! + (i ? 0 : oka) };
  });
}

// ---- kept on this device ----

const KEY = 'mahjong.physical';
export function load(): Game | null {
  try {
    const g = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Game | null;
    if (!g || g.names.length !== 4) return null;
    play(g); // a broken one throws
    return g.id ? g : { ...g, id: newId() };
  } catch {
    return null;
  }
}
export function save(g: Game): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(g));
  } catch {
    /* no storage: the game lasts as long as the page */
  }
}
