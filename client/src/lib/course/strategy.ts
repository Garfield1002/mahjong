/**
 * The coach, in two layers short enough to read mid-hand:
 *  - strategy: a posture (attack, careful, fold; locked in riichi) and a route
 *    (the yaku the hand is going for), steady within a hand, every change
 *    announced with its reason
 *  - tactics: the move now, in one line, led by the route (the long why is a
 *    tap away); no shanten or tile counts
 * and after each move, a word when it went against the plan (✗) or nailed a
 * moment that matters (✓), tallied per hand.
 *
 * Built on the bot's ratings (rateDiscards: shanten, ukeire, danger per
 * discard), so a route is only followed while it costs no shape.
 */
import {
  chooseBotAction,
  countsOf,
  doraFromIndicator,
  isHonor,
  isSimple,
  isYaochuu,
  rateDiscards,
  shanten,
  shantenChiitoitsu,
  shantenStandard,
  type Action,
  type DiscardRating,
  type PlayerView,
  type RatedDiscard,
  type SeatView,
} from '@mahjong/engine';
import { explainDiscard, hintFor, roleOf } from './explain';

export type Posture = 'attack' | 'careful' | 'fold' | 'riichi';
export type RouteKey =
  | 'shousangen'
  | 'chinitsu'
  | 'honitsu'
  | 'chiitoi'
  | 'toitoi'
  | 'ittsuu'
  | 'sanshoku'
  | 'junchan'
  | 'chanta'
  | 'yakuhai'
  | 'tanyao'
  | 'noyaku'
  | 'shape'
  | 'riichi';

export interface Route {
  key: RouteKey;
  /** English, a few words: "Half flush" */
  title: string;
  /** the yaku, by its name on the win card ("Honitsu") */
  yaku?: string;
  /** other yaku it stacks with ("Riichi", "Yakuhai (chun)") */
  extras: string[];
  /** one sentence: what the route keeps and throws */
  line: string;
  /** han the route is worth with its extras (before dora) */
  han: number;
  /** flush / ittsuu suit (0 characters, 1 circles, 2 bamboo) */
  suit?: number;
  /** the value honor it's built on */
  pair?: number;
  /** sanshoku: the run's low rank (0-based) */
  lo?: number;
}

export interface Plan {
  posture: Posture;
  /** "Push", "Careful", "Fold", "Riichi"; null for a plain attack with nobody close */
  label: string | null;
  /** why this posture, naming the deciding factor */
  why: string;
  route: Route;
  dora: number;
  value: 'cheap' | 'decent' | 'big';
}

export interface Move {
  /** the tile to throw */
  kind?: number;
  /** "Throw", "Riichi, throw", "Pon", "Pass", "Not the 4 circles" */
  act: string;
  /** a few words of why */
  why: string;
  /** the full reasoning, a tap away */
  more?: string;
}

export interface Verdict {
  good: boolean;
  text: string;
}

/** one hand's notes: the moves that went against the plan, and the good ones */
export interface Tally {
  off: string[];
  good: number;
}

// ---------------------------------------------------------------- words

const SUITS = ['characters', 'circles', 'bamboo'];
const HONORS = ['East', 'South', 'West', 'North', 'white dragon', 'green dragon', 'red dragon'];
/** "5 circles", "West", "red dragon" */
export const short = (k: number) => (k >= 27 ? HONORS[k - 27]! : `${(k % 9) + 1} ${SUITS[Math.floor(k / 9)]}`);
const suitOf = (k: number) => (k < 27 ? Math.floor(k / 9) : -1);
const rank0 = (k: number) => k % 9;
const isMid = (k: number) => k < 27 && rank0(k) >= 3 && rank0(k) <= 5;
const names = (v: PlayerView, seats: number[]) => seats.map((s) => v.seats[s]?.name ?? '').join(' and ');

// ---------------------------------------------------------------- the hand

interface Facts {
  v: PlayerView;
  me: SeatView;
  hand: number[];
  /** hand only */
  counts: number[];
  /** hand and melds */
  all: number[];
  allCounts: number[];
  open: boolean;
  /** distance to tenpai as it stands (after the best discard, with a tile to throw) */
  best: number;
  values: number[];
  dora: number;
  doraKinds: number[];
  dealer: boolean;
}

function facts(v: PlayerView): Facts | null {
  const me = v.seats.find((s) => s.seat === v.you);
  if (!me?.hand || v.phase !== 'playing') return null;
  const hand = me.hand.map((t) => t.kind);
  const counts = countsOf(hand);
  const all = [...hand, ...me.melds.flatMap((m) => m.tiles)];
  const doraKinds = v.doraIndicators.map(doraFromIndicator);
  const dora =
    all.filter((k) => doraKinds.includes(k)).length + me.hand.filter((t) => t.red).length + me.melds.reduce((n, m) => n + (m.aka ?? 0), 0);
  return {
    v,
    me,
    hand,
    counts,
    all,
    allCounts: countsOf(all),
    open: me.melds.some((m) => m.type !== 'ankan'),
    best: bestShanten(counts.slice(), me.melds.length),
    values: [...new Set([31, 32, 33, 27 + ((v.you - v.dealer + 4) % 4), v.roundWind])],
    dora,
    doraKinds,
    dealer: v.dealer === v.you,
  };
}

function shOf(c: number[], melds: number): number {
  return melds === 0 ? shanten(c, 0) : shantenStandard(c, melds);
}

/** shanten of the hand as it stands: with a tile to throw, the best after throwing */
function bestShanten(counts: number[], melds: number): number {
  const n = counts.reduce((a, b) => a + b, 0);
  if (n % 3 !== 2) return shOf(counts, melds);
  let best = 9;
  for (let k = 0; k < 34; k++) {
    if (!counts[k]) continue;
    counts[k]!--;
    best = Math.min(best, shOf(counts, melds));
    counts[k]!++;
  }
  return best;
}

function yakuhaiName(v: PlayerView, k: number): string {
  if (k === 31) return 'Yakuhai (haku)';
  if (k === 32) return 'Yakuhai (hatsu)';
  if (k === 33) return 'Yakuhai (chun)';
  return k === v.roundWind ? 'Yakuhai (round wind)' : 'Yakuhai (seat wind)';
}

/** han a value honor's triplet is worth (a double wind is 2) */
function valueHan(f: Facts, k: number): number {
  const seat = 27 + ((f.v.you - f.v.dealer + 4) % 4);
  return k >= 31 ? 1 : (k === seat ? 1 : 0) + (k === f.v.roundWind ? 1 : 0);
}

// ---------------------------------------------------------------- routes

type Found = Omit<Route, 'extras'>;

/** the suit most of the hand is in */
function flushSuit(f: Facts): number {
  const n = [0, 1, 2].map((s) => f.all.filter((k) => suitOf(k) === s).length);
  return n.indexOf(Math.max(...n));
}

/** every called meld fits */
const meldsFit = (f: Facts, fits: (k: number) => boolean) => f.me.melds.every((m) => m.tiles.every(fits));

/** chanta / junchan shape: few middle tiles, plenty of ends, every meld has an end */
function endsFit(f: Facts, rel: boolean): boolean {
  const mid = f.all.filter(isMid).length;
  // ends that are doing something (a pair, or a run's edge): a lone 9 isn't a set
  const ends = f.all.filter((k) => isYaochuu(k) && (inShape(f, k) || f.me.melds.some((m) => m.tiles.includes(k)))).length;
  return mid <= (rel ? 2 : 1) && ends >= (rel ? 5 : 6) && f.best <= 3 && f.me.melds.every((m) => m.tiles.some(isYaochuu));
}

/**
 * Each route, if the hand is about two-thirds there (`rel`: a little less,
 * for the route the hand is already on, so it doesn't flicker).
 */
const DETECT = {
  shousangen(f: Facts, rel: boolean): Found | null {
    const d = [31, 32, 33].map((k) => f.allCounts[k]!);
    if (d.some((n) => n === 0) || d.reduce((a, n) => a + Math.min(n, 3), 0) < (rel ? 5 : 6)) return null;
    return { key: 'shousangen', title: 'Little three dragons', yaku: 'Shousangen', han: 4, line: 'Two dragon triplets and a dragon pair: keep every dragon, pon them.' };
  },
  chinitsu(f: Facts, rel: boolean): Found | null {
    const s = flushSuit(f);
    const honors = f.all.filter(isHonor).length;
    const off = f.all.length - honors - f.all.filter((k) => suitOf(k) === s).length;
    if (honors > 0 || off > (rel ? 2 : 1) || !meldsFit(f, (k) => suitOf(k) === s)) return null;
    return { key: 'chinitsu', title: 'Full flush', yaku: 'Chinitsu', suit: s, han: f.open ? 5 : 6, line: `Only ${SUITS[s]}: everything else goes.` };
  },
  honitsu(f: Facts, rel: boolean): Found | null {
    const s = flushSuit(f);
    const n = f.all.filter((k) => suitOf(k) === s).length;
    const off = f.all.length - f.all.filter(isHonor).length - n;
    if (n < 7 || off > (rel ? 4 : 3) || !meldsFit(f, (k) => isHonor(k) || suitOf(k) === s)) return null;
    return { key: 'honitsu', title: 'Half flush', yaku: 'Honitsu', suit: s, han: f.open ? 2 : 3, line: `Keep ${SUITS[s]} and honors; the other suits go.` };
  },
  chiitoi(f: Facts, rel: boolean): Found | null {
    // two triplets already: that's all triplets, not pairs
    if (f.me.melds.length || f.counts.filter((n) => n >= 3).length >= 2) return null;
    const pairs = f.counts.filter((n) => n >= 2).length;
    if (pairs < (rel ? 4 : 5) || shantenChiitoitsu(f.counts) > shantenStandard(f.counts, 0)) return null;
    return { key: 'chiitoi', title: 'Seven pairs', yaku: 'Chiitoitsu', han: 2, line: 'Keep pairs, throw singles: seven different pairs win.' };
  },
  toitoi(f: Facts, rel: boolean): Found | null {
    if (f.me.melds.some((m) => m.type === 'chi')) return null;
    const sets = f.me.melds.length + f.counts.filter((n) => n >= 3).length;
    const pairs = f.counts.filter((n) => n === 2).length;
    if (sets < (rel ? 1 : 2) || sets + pairs < (rel ? 4 : 5)) return null;
    return { key: 'toitoi', title: 'All triplets', yaku: 'Toitoi', han: 2, line: 'Pairs into triplets: pon them; runs and singles go.' };
  },
  ittsuu(f: Facts, rel: boolean): Found | null {
    for (let s = 0; s < 3; s++) {
      const have = [0, 3, 6].map((lo) => [0, 1, 2].filter((d) => f.allCounts[s * 9 + lo + d]! > 0).length);
      if (have.reduce((a, b) => a + b, 0) >= (rel ? 7 : 8) && have.every((h) => h >= 2)) {
        return { key: 'ittsuu', title: 'Pure straight', yaku: 'Ittsuu', suit: s, han: f.open ? 1 : 2, line: `1-2-3, 4-5-6, 7-8-9 of ${SUITS[s]}: keep those tiles.` };
      }
    }
    return null;
  },
  sanshoku(f: Facts, rel: boolean): Found | null {
    for (let lo = 0; lo < 7; lo++) {
      const have = [0, 1, 2].map((s) => [0, 1, 2].filter((d) => f.allCounts[s * 9 + lo + d]! > 0).length);
      if (have.reduce((a, b) => a + b, 0) >= (rel ? 7 : 8) && have.every((h) => h >= 2)) {
        return { key: 'sanshoku', title: 'Three-colour straight', yaku: 'Sanshoku doujun', lo, han: f.open ? 1 : 2, line: `${lo + 1}-${lo + 2}-${lo + 3} in all three suits: keep those tiles.` };
      }
    }
    return null;
  },
  junchan(f: Facts, rel: boolean): Found | null {
    if (!endsFit(f, rel) || f.all.filter(isHonor).length > (rel ? 1 : 0)) return null;
    return { key: 'junchan', title: 'A 1 or 9 in every set', yaku: 'Junchan', han: f.open ? 2 : 3, line: 'Every set holds a 1 or a 9: middle tiles and honors go.' };
  },
  chanta(f: Facts, rel: boolean): Found | null {
    if (!endsFit(f, rel)) return null;
    return { key: 'chanta', title: 'An end in every set', yaku: 'Chanta', han: f.open ? 1 : 2, line: 'Every set holds a 1, a 9 or an honor: middle tiles go.' };
  },
  yakuhai(f: Facts): Found | null {
    const meld = f.me.melds.find((m) => m.type !== 'chi' && f.values.includes(m.tiles[0]!));
    const k = meld ? meld.tiles[0]! : f.values.find((x) => f.counts[x]! >= 2);
    if (k == null) return null;
    const three = !!meld || f.counts[k]! >= 3;
    return {
      key: 'yakuhai',
      title: three ? 'Value triplet' : 'Value pair',
      yaku: yakuhaiName(f.v, k),
      pair: k,
      han: valueHan(f, k),
      line: three ? `Three ${short(k)}s are your yaku: calls are free, race to tenpai.` : `Pon a third ${short(k)} and you have a yaku; then calls are free.`,
    };
  },
  tanyao(f: Facts, rel: boolean): Found | null {
    if (f.me.melds.some((m) => m.tiles.some((k) => !isSimple(k)))) return null;
    if (f.all.filter(isYaochuu).length > (rel ? 3 : 2) || f.best > 3) return null;
    const ends = [...new Set(f.hand.filter((k) => !isSimple(k)))];
    return { key: 'tanyao', title: 'All simples', yaku: 'Tanyao', han: 1, line: ends.length ? `Lose the ${ends.map(short).join(', ')}: all 2–8 is a yaku, even open.` : 'Every tile is 2–8: a yaku, even after a call.' };
  },
};
type Detected = keyof typeof DETECT;
const ORDER: Detected[] = ['shousangen', 'chinitsu', 'honitsu', 'chiitoi', 'toitoi', 'ittsuu', 'sanshoku', 'junchan', 'chanta', 'yakuhai', 'tanyao'];

function withExtras(f: Facts, r: Found): Route {
  const extras: string[] = [];
  let han = r.han;
  if (!f.open && r.key !== 'riichi' && r.key !== 'shape') extras.push('Riichi'), (han += 1);
  if (r.key !== 'yakuhai' && r.key !== 'shousangen') {
    const k = f.values.find((x) => f.allCounts[x]! >= 2);
    if (k != null) extras.push(yakuhaiName(f.v, k)), (han += valueHan(f, k));
  }
  return { ...r, extras, han };
}

function routeFor(f: Facts, prev: Route | null, dropped: Set<RouteKey>): Route {
  // the route the hand is on stays while it's still alive
  if (prev && !dropped.has(prev.key) && prev.key in DETECT) {
    const r = DETECT[prev.key as Detected](f, true);
    if (r) return withExtras(f, r);
  }
  for (const key of ORDER) {
    if (dropped.has(key)) continue;
    const r = DETECT[key](f, false);
    if (r) return withExtras(f, r);
  }
  if (f.open) return { key: 'noyaku', title: 'No yaku', extras: [], han: 0, line: 'This open hand has no yaku, so it can’t win: play safe.' };
  if (f.best >= 3 && f.me.discards.length < 6 && !dropped.size) {
    return { key: 'shape', title: 'Keep tiles that touch', extras: [], han: 1, line: 'Early on, throw the loners: lone honors, and 1s and 9s with no neighbour. Keep middle tiles with a neighbour, like 4-5 or 6-8, that can grow into runs.' };
  }
  return { key: 'riichi', title: 'Closed hand', yaku: 'Riichi', extras: [], han: 1, line: 'Stay closed, reach tenpai, declare riichi: that’s the yaku.' };
}

/** the route would rather this kind went */
function offRoute(r: Route, f: Facts, k: number): boolean {
  switch (r.key) {
    case 'honitsu':
      return k < 27 && suitOf(k) !== r.suit;
    case 'chinitsu':
      return suitOf(k) !== r.suit;
    case 'tanyao':
      return !isSimple(k);
    case 'chiitoi':
    case 'toitoi':
      return f.counts[k] === 1;
    case 'junchan':
      return isHonor(k) || isMid(k);
    case 'chanta':
      return isMid(k);
    default:
      return false;
  }
}

/** the route is built on this kind */
function onRoute(r: Route, f: Facts, k: number): boolean {
  if (r.extras.some((e) => e.startsWith('Yakuhai')) && f.values.includes(k) && f.counts[k]! >= 2) return true;
  switch (r.key) {
    case 'honitsu':
    case 'chinitsu':
      return suitOf(k) === r.suit;
    case 'ittsuu':
      // a spare copy isn't needed
      return suitOf(k) === r.suit && f.counts[k] === 1;
    case 'yakuhai':
      return k === r.pair;
    case 'shousangen':
      return k >= 31;
    case 'chiitoi':
    case 'toitoi':
      return f.counts[k]! >= 2;
    case 'sanshoku':
      return k < 27 && rank0(k) >= r.lo! && rank0(k) <= r.lo! + 2 && f.counts[k] === 1;
    case 'junchan':
      return isYaochuu(k) && !isHonor(k) && inShape(f, k);
    case 'chanta':
      return isYaochuu(k) && inShape(f, k);
    default:
      return false;
  }
}

/** a pair, or a suit neighbour within two: the tile is doing something */
function inShape(f: Facts, k: number): boolean {
  if (f.counts[k]! >= 2) return true;
  if (k >= 27) return false;
  return [-2, -1, 1, 2].some((d) => k + d >= 0 && suitOf(k + d) === suitOf(k) && f.counts[k + d]! > 0);
}

// ---------------------------------------------------------------- posture

interface Threat {
  seat: number;
  weight: number;
  riichi: boolean;
}

function threatsOf(v: PlayerView): Threat[] {
  const out: Threat[] = [];
  for (const s of v.seats) {
    if (s.seat === v.you) continue;
    const open = s.melds.filter((m) => m.type !== 'ankan').length;
    if (s.riichi || s.discards.some((d) => d.riichi)) out.push({ seat: s.seat, weight: 1, riichi: true });
    else if (open >= 3) out.push({ seat: s.seat, weight: 0.6, riichi: false });
    else if (s.melds.length >= 2 && v.wallRemaining < 30) out.push({ seat: s.seat, weight: 0.3, riichi: false });
  }
  return out;
}

const LABEL: Record<Posture, string> = { attack: 'Push', careful: 'Careful', fold: 'Fold', riichi: 'Riichi' };

/** push, careful or fold: closeness, the hand's worth, dealer, the wall */
function postureFor(f: Facts, route: Route): Pick<Plan, 'posture' | 'label' | 'why' | 'value'> {
  const han = route.han + f.dora;
  const value: Plan['value'] = han >= 5 ? 'big' : han >= 3 ? 'decent' : 'cheap';
  if (f.me.riichi) return { posture: 'riichi', label: 'Riichi', value, why: 'Locked in: every tile that doesn’t win goes straight back out.' };
  const threats = threatsOf(f.v);
  if (!threats.length) return { posture: 'attack', label: null, value, why: '' };
  const riichi = threats.filter((t) => t.riichi).map((t) => t.seat);
  const who = riichi.length ? `${names(f.v, riichi)}’s riichi` : `${names(f.v, threats.map((t) => t.seat))} looks ready`;
  const wall = f.v.wallRemaining;
  const worth = value === 'big' ? 'a big hand' : value === 'decent' ? 'a decent hand' : 'a cheap hand';
  const out = (posture: Posture, why: string) => ({ posture, label: LABEL[posture], value, why });

  if (!riichi.length) {
    // open hands that look ready: only fold far and late
    if (f.best >= 2 && wall < 25) return out('fold', `${who}, few tiles are left and you’re far from tenpai: play safe.`);
    return out('careful', `${who}: keep building, but don’t feed them scary tiles.`);
  }
  if (f.best <= 0) {
    if (value !== 'cheap' || f.dealer) return out('attack', `${who}, but you’re tenpai on ${worth}: push.`);
    return out('careful', `${who}; you’re tenpai, but on ${worth}: push only with tiles that aren’t scary.`);
  }
  if (f.best === 1) {
    if (value === 'big') return out('careful', `${who}; you’re close with ${worth}: push, but skip scary tiles.`);
    if (value === 'decent' && (TUNE.foldMore ? f.dealer && wall >= 30 : wall >= 30 || f.dealer)) return out('careful', `${who}; you’re close with ${worth}${f.dealer ? ' as dealer' : ''}: push carefully.`);
    return out('fold', `${who}, and ${value === 'cheap' ? 'your hand is cheap' : 'few tiles are left'}: not worth the risk. Throw only safe tiles.`);
  }
  if (value === 'big' && wall >= 45) return out('careful', `${who}; you’re far from tenpai, but it’s ${worth} and early: careful.`);
  return out('fold', `${who}, and you’re far from tenpai: don’t race. Throw only safe tiles.`);
}

// ---------------------------------------------------------------- tactics

/** danger at or above this is a scary tile (the bot's scale: genbutsu 0, a live middle tile 10) */
const SCARY = 5;

// ---------------------------------------------------------------- value

/** a non-dealer ron at 30 fu, by han (limits from 5) */
const HAN_POINTS = [0, 1000, 2000, 3900, 7700, 8000, 12000, 12000, 16000, 16000, 16000, 24000, 24000, 32000];
function pointsFor(han: number, dealer: boolean): number {
  const h = Math.max(0, Math.min(13, han));
  const lo = Math.floor(h);
  const p = HAN_POINTS[lo]! + (HAN_POINTS[Math.min(13, lo + 1)]! - HAN_POINTS[lo]!) * (h - lo);
  return p * (dealer ? 1.5 : 1);
}

/** one candidate discard, valued: how likely the hand wins after it, and what it's worth */
interface Eval {
  kind: number;
  shanten: number;
  /** live tiles that improve the hand after it */
  outs: number;
  han: number;
  points: number;
  win: number;
  ev: number;
}

/** live tiles that would bring a 13-tile hand closer than `s` */
function outsOf(f: Facts, counts: number[], s: number, unseen: number[]): number {
  let n = 0;
  for (let k = 0; k < 34; k++) {
    if (!unseen[k] || counts[k]! >= 4) continue;
    counts[k]!++;
    if (shOf(counts, f.me.melds.length) < s) n += unseen[k]!;
    counts[k]!--;
  }
  return n;
}

/**
 * The chance the hand wins from here: `s` steps to tenpai and one to win,
 * each draw finding one of `outs` among the unseen tiles (the last step can
 * also ron off three players, unless furiten); someone else may end the hand
 * first.
 */
function winChance(s: number, outs: number, unseen: number, wall: number, ron: boolean): number {
  const draws = Math.max(0, Math.floor(wall / 4));
  const need = s + 1;
  const p = Math.min(0.5, outs / Math.max(1, unseen));
  let at = new Array(need + 1).fill(0);
  at[0] = 1;
  let won = 0;
  for (let t = 0; t < draws; t++) {
    const next = new Array(need + 1).fill(0);
    for (let i = 0; i < need; i++) {
      const q = i === need - 1 ? Math.min(0.9, p * (ron ? 3 : 1)) : p;
      next[i + 1] += at[i] * q;
      next[i] += at[i] * (1 - q);
    }
    won += next[need];
    next[need] = 0;
    at = next.map((x) => x * 0.96);
  }
  return won;
}

/** what the hand is worth after throwing `k`: its best route, the dora it keeps, riichi if closed */
function hanAfter(f: Facts, k: number, s: number): number {
  const counts = f.counts.slice();
  counts[k]!--;
  const all = f.all.slice();
  all.splice(all.indexOf(k), 1);
  const hi = f.hand.indexOf(k);
  const reds = f.me.hand!.filter((t) => t.kind === k);
  const lostDora = (f.doraKinds.includes(k) ? 1 : 0) + (reds.length && reds.every((t) => t.red) ? 1 : 0);
  const g: Facts = { ...f, hand: f.hand.filter((_, i) => i !== hi), counts, all, allCounts: countsOf(all), best: s, dora: f.dora - lostDora };
  let route = 0;
  for (const key of ORDER) {
    const r = DETECT[key](g, false);
    if (r) route = Math.max(route, withExtras(g, r).han - (g.open ? 0 : 1));
  }
  // a route two-thirds there isn't made yet
  const made = route * TUNE.made;
  if (g.open) return made > 0 ? made + g.dora : 0;
  // closed: riichi, and a little for tsumo, ura and ippatsu
  return made + 1.6 + g.dora;
}

const evals = new WeakMap<DiscardRating, Map<number, Eval>>();
/** how far back from the fastest shape a bigger hand may step (tuned by the coach sim) */
let STEP_BACK = (_f: Facts, _best: number) => 0;
/** how much of a route two-thirds there counts as made; how close to the most outs a choice must stay */
// chosen on the coach sim (2 000 East-only games a setting): most points a game, fewest deal-ins
const TUNE = { made: 0.5, outsFloor: 0, risk: 1, scary: 5, foldMore: true };
/** for the sim: try other settings */
export function tuneCoach(o: { stepBack?: (wall: number, best: number) => number; made?: number; outsFloor?: number; risk?: number; scary?: number; foldMore?: boolean }): void {
  if (o.stepBack) {
    const fn = o.stepBack;
    STEP_BACK = (f, best) => fn(f.v.wallRemaining, best);
  }
  if (o.made != null) TUNE.made = o.made;
  if (o.outsFloor != null) TUNE.outsFloor = o.outsFloor;
  if (o.risk != null) TUNE.risk = o.risk;
  if (o.scary != null) TUNE.scary = o.scary;
  if (o.foldMore != null) TUNE.foldMore = o.foldMore;
}

/** every discard worth weighing, valued (kept with the rating for the words) */
function valueAll(f: Facts, p: Plan, r: DiscardRating): Map<number, Eval> {
  const had = evals.get(r);
  if (had) return had;
  const out = new Map<number, Eval>();
  const best = Math.min(...r.rated.map((x) => x.shanten));
  // early on, a step back is worth weighing for a much bigger hand
  const reach = best + STEP_BACK(f, best);
  const unseen = r.unseen.reduce((a, b) => a + b, 0);
  const riichiThreat = r.threats.filter((t) => t.weight >= 1);
  for (const x of r.rated) {
    if (x.shanten > reach) continue;
    const counts = f.counts.slice();
    counts[x.kind]!--;
    const outs = outsOf(f, counts, x.shanten, r.unseen);
    const han = hanAfter(f, x.kind, x.shanten);
    const points = pointsFor(han, f.dealer);
    const win = winChance(x.shanten, outs, unseen, f.v.wallRemaining, !x.furiten);
    // dealing in: about 1% a danger point against each riichi, at around 6 000
    const risk = riichiThreat.reduce((a, t) => a + t.weight * x.danger * 0.012, 0) * 6000 * TUNE.risk;
    out.set(x.kind, { kind: x.kind, shanten: x.shanten, outs, han, points, win, ev: win * points - risk });
  }
  evals.set(r, out);
  return out;
}

/** the fastest discard: closest to tenpai, then the most outs */
function fastest(m: Map<number, Eval>): Eval {
  return [...m.values()].sort((a, b) => a.shanten - b.shanten || b.outs - a.outs)[0]!;
}

/** "about twice", "about 3×" */
function times(a: number, b: number): string {
  const x = a / Math.max(1, b);
  if (x < 1.75) return 'a good deal more';
  if (x < 2.5) return 'about twice as much';
  return `about ${Math.round(x)}× as much`;
}

/** the value choice: `x` keeps a much bigger hand than the faster `y` */
function bigger(r: DiscardRating, x: number, y: number): [Eval, Eval] | null {
  const m = evals.get(r);
  const ex = m?.get(x);
  const ey = m?.get(y);
  return ex && ey && ex.points > ey.points * 1.3 && ey.outs >= ex.outs ? [ex, ey] : null;
}

/** the coach's discard (the most points it can expect), and whether the route would rather keep it */
function pickFor(f: Facts, p: Plan, r: DiscardRating): { x: RatedDiscard; costs: boolean } {
  if (p.posture === 'fold') return { x: [...r.rated].sort((a, b) => a.danger - b.danger)[0]!, costs: false };
  const m = valueAll(f, p, r);
  let cands = r.rated.filter((x) => m.has(x.kind));
  if (TUNE.outsFloor > 0) {
    const most = Math.max(...cands.filter((x) => x.shanten === Math.min(...cands.map((c) => c.shanten))).map((x) => m.get(x.kind)!.outs));
    const keep = cands.filter((x) => m.get(x.kind)!.outs >= most * TUNE.outsFloor);
    if (keep.length) cands = keep;
  }
  if (p.posture === 'careful') {
    const calm = cands.filter((x) => x.danger < TUNE.scary);
    if (calm.length) cands = calm;
  }
  // the most expected points; among near-equal ones the route leads (off-route
  // tiles first), and near-ties beyond that go the way the bot would
  const ev = (x: RatedDiscard) => m.get(x.kind)!.ev;
  const top = Math.max(...cands.map(ev));
  const near = (x: RatedDiscard, by: number) => ev(x) >= top - Math.abs(top) * by;
  const close = cands.filter((x) => near(x, 0.05));
  const x =
    close.find((c) => offRoute(p.route, f, c.kind)) ??
    close.find((c) => !onRoute(p.route, f, c.kind)) ??
    cands.find((c) => near(c, 0.02))!;
  if (!onRoute(p.route, f, x.kind)) return { x, costs: false };
  // the best tile is one the route keeps: follow the route if that costs little, else drop it
  const keep = cands.filter((c) => !onRoute(p.route, f, c.kind) && near(c, 0.1));
  return keep.length ? { x: keep[0]!, costs: false } : { x, costs: true };
}

function safeShort(v: PlayerView, r: DiscardRating, k: number): string {
  const seats = r.threats.filter((t) => t.weight >= 1).map((t) => t.seat);
  const ts = seats.length ? seats : r.threats.map((t) => t.seat);
  const threw = (s: number, x: number) => v.seats[s]!.discards.some((d) => d.kind === x);
  if (ts.length && ts.every((s) => threw(s, k))) return `${names(v, ts)} threw one: can’t win on it.`;
  if (r.unseen[k] === 0) return 'every copy is in sight.';
  if (k >= 27 && r.unseen[k]! <= 1) return 'only one copy is hidden.';
  if (k < 27 && ts.length) {
    const s = [k - 3, k + 3].find((x) => x >= 0 && suitOf(x) === suitOf(k) && ts.every((t) => threw(t, x)));
    if (s != null) return `suji: they threw the ${(s % 9) + 1}.`;
  }
  return 'the least risky tile you hold.';
}

function riskShort(v: PlayerView, r: DiscardRating, k: number): string {
  const seats = r.threats.filter((t) => t.weight >= 1).map((t) => t.seat);
  const who = names(v, seats.length ? seats : r.threats.map((t) => t.seat));
  return k >= 27 ? `${r.unseen[k]} still hidden, ${who} could want one` : `${who} never threw it`;
}

const OFF_WHY: Partial<Record<RouteKey, string>> = {
  honitsu: 'off-suit: the flush doesn’t want it.',
  chinitsu: 'off-suit: the flush doesn’t want it.',
  tanyao: 'not 2–8: tanyao has no room for it.',
  chiitoi: 'a single: seven pairs keeps pairs.',
  toitoi: 'a single: all triplets wants pairs.',
  junchan: 'every set needs a 1 or 9; this can’t give one.',
  chanta: 'a middle tile: every set needs an end.',
};
const ON_WHY: Partial<Record<RouteKey, string>> = {
  honitsu: 'the flush keeps it.',
  chinitsu: 'the flush keeps it.',
  yakuhai: 'that pair is your yaku.',
  shousangen: 'the dragons are the plan.',
  chiitoi: 'it breaks a pair.',
  toitoi: 'it breaks a pair.',
  ittsuu: 'it’s part of the 1–9 straight.',
  sanshoku: 'it’s part of the three-colour straight.',
  junchan: 'it’s an end your sets need.',
  chanta: 'it’s an end your sets need.',
};

function pickShort(f: Facts, p: Plan, r: DiscardRating, x: RatedDiscard, riichi: boolean): string {
  const k = x.kind;
  if (p.posture === 'fold') return safeShort(f.v, r, k);
  if (x.shanten === 0) return `tenpai on ${x.waits.map(short).join(' · ')}.${riichi ? ' Declare riichi.' : ''}`;
  const m = evals.get(r);
  const fast = m && fastest(m);
  const big = fast && fast.kind !== k ? bigger(r, k, fast.kind) : null;
  if (big) return `slower than the ${short(fast!.kind)}, but it keeps a hand worth ${times(big[0].points, big[1].points)}.`;
  if (offRoute(p.route, f, k)) return OFF_WHY[p.route.key]!;
  if (p.posture === 'careful' && r.threats.length) return `safe enough: ${safeShort(f.v, r, k)}`;
  if (r.unseen[k] === 0 && f.counts[k]! < 2) return 'every other copy is out: it can’t grow.';
  if (roleOf(f.counts, k)) return 'the weakest of your partial sets: you lose least without it.';
  if (isHonor(k)) {
    // copies already thrown: say so (they are why it's let go, and they make it safer)
    const gone = 3 - r.unseen[k]!;
    const safer = r.threats.length ? ', and it’s safer for it' : '';
    if (f.values.includes(k)) {
      if (gone === 2) return `two are already out: it can only pair now${safer}.`;
      if (gone === 1) return `one is already out: a pon is a longer shot still${safer}.`;
      return 'a lone value honor: two more is a long shot.';
    }
    return gone ? `a lone honor that’s worth nothing to you, and ${gone === 1 ? 'one is' : 'two are'} already out.` : 'a lone honor that’s worth nothing to you.';
  }
  if (!isSimple(k)) return 'a lonely end tile.';
  return 'no neighbours to build with.';
}

function notShort(f: Facts, p: Plan, r: DiscardRating, x: RatedDiscard, y: RatedDiscard): string {
  const k = y.kind;
  if (p.posture === 'fold' && y.danger > x.danger) return `risky: ${riskShort(f.v, r, k)}.`;
  if (y.shanten > x.shanten) return x.shanten === 0 ? 'it breaks your tenpai.' : 'it breaks up a set you’re building.';
  if (y.furiten && !x.furiten) return 'furiten: you already threw a tile it waits on.';
  const big = bigger(r, x.kind, k);
  if (big) return `faster, but cheaper: the ${short(x.kind)} keeps a hand worth ${times(big[0].points, big[1].points)}.`;
  if (onRoute(p.route, f, k) && !onRoute(p.route, f, x.kind)) return ON_WHY[p.route.key] ?? 'the plan keeps it.';
  if (p.posture === 'careful' && y.danger >= SCARY && x.danger < SCARY) return `scary: ${riskShort(f.v, r, k)}.`;
  if (Math.round(y.ukeire) < Math.round(x.ukeire)) return `fewer draws help after it than after the ${short(x.kind)}.`;
  if (r.dora.includes(k)) return 'it’s a dora: worth a han if you win.';
  return 'close call: either is fine.';
}

const kindOfId = (f: Facts, id: number) => f.me.hand!.find((t) => t.id === id)?.kind;

// ---------------------------------------------------------------- calls

interface CallAdvice {
  action: Action;
  why: string;
}

/** distance to tenpai after a call using `used`, throwing the best tile after */
function afterCall(f: Facts, used: number[], called: number): number {
  const c = f.counts.slice();
  for (const u of used) c[u]!--;
  let best = 9;
  for (let k = 0; k < 34; k++) {
    if (!c[k] || k === called) continue;
    c[k]!--;
    best = Math.min(best, shantenStandard(c, f.me.melds.length + 1));
    c[k]!++;
  }
  return best;
}

/** copies of `k` you can't see: in walls, dead wall or other hands */
function unseenOf(f: Facts, k: number): number {
  let n = 4 - f.counts[k]!;
  for (const s of f.v.seats) {
    for (const d of s.discards) if (d.calledBy == null && d.kind === k) n--;
    for (const m of s.melds) for (const x of m.tiles) if (x === k) n--;
  }
  for (const i of f.v.doraIndicators) if (i === k) n--;
  return Math.max(0, n);
}

/** the route decides; fold and careful veto; each call names what opening costs */
function callAdvice(f: Facts, p: Plan): CallAdvice {
  const v = f.v;
  const pass = v.legal.find((a) => a.type === 'pass')!;
  const k = v.claim?.tile.kind ?? -1;
  if (f.me.riichi) return { action: pass, why: 'in riichi, only a win counts.' };
  const calls = v.legal.filter((a) => a.type === 'pon' || a.type === 'chi');
  if (!calls.length) return { action: pass, why: 'let it go.' };
  if (p.posture === 'fold') return { action: pass, why: 'calling would spend your safe tiles.' };
  if (p.posture === 'careful') return { action: pass, why: 'careful: opening up now leaves fewer safe tiles.' };
  const cur = f.best;
  const pon = calls.find((a) => a.type === 'pon');
  const opens = f.open ? '' : ' You give up riichi.';
  const r = p.route;
  const used = (a: Action) => (a.type === 'pon' ? [k, k] : a.type === 'chi' ? a.tiles : []);
  const better = (a: Action) => afterCall(f, used(a), k) < cur;

  if (pon && f.values.includes(k) && afterCall(f, [k, k], k) <= cur) return { action: pon, why: `three ${short(k)}s are a yaku.${opens}` };
  if (r.key === 'shousangen' && pon && k >= 31) return { action: pon, why: `the dragons are the plan.${opens}` };
  if ((r.key === 'honitsu' || r.key === 'chinitsu') && (suitOf(k) === r.suit || (r.key === 'honitsu' && isHonor(k)))) {
    const off = f.all.filter((x) => (r.key === 'honitsu' ? x < 27 : true) && suitOf(x) !== r.suit).length;
    const a = calls.find(better);
    if (a && off <= 2) return { action: a, why: `it fits the flush and gets you closer. Open, it drops to ${r.key === 'honitsu' ? 2 : 5} han.` };
    if (a) return { action: pass, why: 'the flush isn’t solid yet: stay closed for now.' };
  }
  if (r.key === 'toitoi' && pon && better(pon)) return { action: pon, why: `all triplets takes open pons and keeps its 2 han.${opens}` };
  if ((r.key === 'sanshoku' || r.key === 'ittsuu') && k < 27) {
    const fits = calls.find((a) => {
      if (a.type !== 'chi') return false;
      const lo = Math.min(k, ...a.tiles);
      return r.key === 'sanshoku' ? rank0(lo) === r.lo : suitOf(lo) === r.suit && rank0(lo) % 3 === 0;
    });
    if (fits && better(fits)) return { action: fits, why: 'it’s the missing run. Open, the straight drops to 1 han.' };
  }
  // a value triplet, or a value pair that can still fill, is a yaku in waiting:
  // any call that gets you closer is worth it (Tenhou lets the yaku come last)
  if (r.key !== 'chiitoi') {
    const trip = f.me.melds.some((m) => m.type !== 'chi' && f.values.includes(m.tiles[0]!)) || f.values.some((x) => f.counts[x]! >= 3);
    const pair = f.values.find((x) => f.counts[x] === 2 && unseenOf(f, x) > 0);
    const a = (trip || pair != null) && calls.find(better);
    if (a) {
      return {
        action: a,
        why: trip ? 'your value triplet is the yaku; this gets you closer.' : `the ${short(pair!)} pair is your yaku once a third comes; this gets you closer.${opens}`,
      };
    }
  }
  if (r.key === 'tanyao') {
    const bot = chooseBotAction(v);
    if (bot && bot.type !== 'pass') return { action: bot, why: `all simples keeps its yaku open, and it gets you closer.${opens}` };
  }
  const stay: Partial<Record<RouteKey, string>> = {
    chiitoi: 'seven pairs has to stay closed.',
    riichi: 'stay closed: riichi is your yaku.',
    shape: 'stay closed: riichi will be your yaku.',
    noyaku: 'a call won’t give this hand a yaku.',
    chanta: 'stay closed: the hand is worth more that way.',
    junchan: 'stay closed: the hand is worth more that way.',
  };
  return { action: pass, why: stay[r.key] ?? 'the call doesn’t help this plan.' };
}

// ---------------------------------------------------------------- the coach

const handKey = (v: PlayerView) => `${v.roundWind}|${v.kyoku}|${v.honba}`;

/**
 * One player's coach for a game: keeps the plan steady within a hand,
 * announces changes, gives the move, judges your moves and keeps a tally.
 */
export class Coach {
  plan: Plan | null = null;
  /** "Plan change: …", up until your next move */
  change: string | null = null;
  verdict: Verdict | null = null;
  tally: Tally = { off: [], good: 0 };
  /** plan changes announced, and routes suggested (the sim checks both) */
  changes = 0;
  routesSeen = new Set<RouteKey>();
  private hand = '';
  private dropped = new Set<RouteKey>();
  /** a fold or a route switch the next move can be praised for following */
  private praise: 'fold' | 'switch' | null = null;
  private cache: { v: PlayerView; f: Facts; r: DiscardRating | null; pick: RatedDiscard | null } | null = null;

  /** call with every new view; returns the plan */
  update(v: PlayerView): Plan | null {
    if (this.cache?.v === v) return this.plan;
    const f = facts(v);
    if (!f) return this.plan;
    if (handKey(v) !== this.hand) {
      this.hand = handKey(v);
      this.plan = null;
      this.change = null;
      this.verdict = null;
      this.tally = { off: [], good: 0 };
      this.dropped.clear();
      this.praise = null;
    }
    const prev = this.plan;
    // in riichi the hand is locked: the route it declared on stays
    let route = f.me.riichi && prev ? prev.route : routeFor(f, prev?.route ?? null, this.dropped);
    let plan: Plan = { ...postureFor(f, route), route, dora: f.dora };
    const r = rateDiscards(v);
    let pick: RatedDiscard | null = null;
    let droppedNow = false;
    if (r) {
      let got = pickFor(f, plan, r);
      // keeping to the route would cost shape: drop it, and say so
      for (let i = 0; got.costs && i < 4; i++) {
        this.dropped.add(route.key);
        droppedNow = true;
        route = routeFor(f, null, this.dropped);
        plan = { ...postureFor(f, route), route, dora: f.dora };
        got = pickFor(f, plan, r);
      }
      pick = got.x;
    }
    if (prev) {
      const said: string[] = [];
      if (prev.posture !== plan.posture) {
        said.push(`${prev.label ?? 'Attack'} → ${plan.label ?? 'Attack'}. ${plan.why || 'Nobody is close now: build your hand.'}`);
        if (plan.posture === 'fold') this.praise = 'fold';
      }
      // the early plan → closed hand is just the hand growing up: no news
      const quiet = prev.route.key === 'shape' && plan.route.key === 'riichi';
      if (prev.route.key !== plan.route.key && !quiet && plan.posture !== 'fold' && plan.posture !== 'riichi') {
        const reason = droppedNow ? `Keeping to the ${prev.route.title.toLowerCase()} would cost shape now.` : plan.route.line;
        said.push(`${prev.route.title} → ${plan.route.title}. ${reason}`);
        if (droppedNow) this.praise ??= 'switch';
      }
      if (said.length) {
        this.change = `Plan change: ${said.join(' ')}`;
        this.changes++;
      }
    }
    this.routesSeen.add(plan.route.key);
    this.plan = plan;
    this.cache = { v, f, r, pick };
    return plan;
  }

  /** the move now (+ Tactics); `chosen` (a tile you picked out) asks why not that one */
  move(v: PlayerView, chosen?: number | null): Move | null {
    if (v.phase !== 'playing' || !v.legal.length) return null;
    this.update(v);
    const c = this.cache;
    const p = this.plan;
    if (!c || !p) return null;
    const { f, r, pick } = c;
    const bot = chooseBotAction(v);
    if (!bot) return null;
    if (bot.type === 'tsumo') return { act: 'Tsumo', why: 'your hand is complete: win!' };
    if (bot.type === 'ron') return { act: 'Ron', why: 'that tile wins!' };
    if (v.legal.some((a) => a.type === 'pass')) {
      const a = callAdvice(f, p);
      const act = a.action.type === 'pass' ? 'Pass' : a.action.type === 'chi' ? 'Chi' : a.action.type === 'pon' ? 'Pon' : 'Kan';
      return { act, why: a.why };
    }
    if (bot.type === 'kyuushu') return { act: 'Abort', why: 'too many scattered ends and honors: redeal (九種九牌).', more: hintFor(v)?.text };
    if ((bot.type === 'ankan' || bot.type === 'kakan') && p.posture !== 'fold') return { act: 'Kan', why: 'costs nothing, and turns over a new dora.' };
    if (!r || !pick) return null;
    const x = pick;
    const riichi = this.riichiOn(f, p, x);
    const y = chosen == null || chosen === x.kind ? null : r.rated.find((z) => z.kind === chosen);
    if (y) return { kind: x.kind, act: `Not the ${short(y.kind)}`, why: notShort(f, p, r, x, y), more: explainDiscard(v, riichi, chosen, x.kind)?.text };
    return { kind: x.kind, act: riichi ? 'Riichi, throw' : 'Throw', why: pickShort(f, p, r, x, riichi), more: explainDiscard(v, riichi, null, x.kind)?.text };
  }

  /** the action the coach would take (the sim plays it) */
  action(v: PlayerView): Action | null {
    this.update(v);
    const c = this.cache;
    const p = this.plan;
    const bot = chooseBotAction(v);
    if (!c || !p || !bot || c.v !== v) return bot;
    if (bot.type === 'tsumo' || bot.type === 'ron' || bot.type === 'kyuushu') return bot;
    if (v.legal.some((a) => a.type === 'pass')) return callAdvice(c.f, p).action;
    if ((bot.type === 'ankan' || bot.type === 'kakan') && p.posture !== 'fold') return bot;
    if (!c.pick) return bot;
    const x = c.pick;
    const ds = v.legal.filter((a): a is Extract<Action, { type: 'discard' }> => a.type === 'discard' && kindOfId(c.f, a.tileId) === x.kind);
    const d = ds.find((a) => !c.f.me.hand!.find((t) => t.id === a.tileId)!.red) ?? ds[0];
    if (!d) return bot;
    return this.riichiOn(c.f, p, x) && d.riichi ? d : { type: 'discard', seat: d.seat, tileId: d.tileId };
  }

  private riichiOn(f: Facts, p: Plan, x: RatedDiscard): boolean {
    return (
      p.posture !== 'fold' && !f.me.riichi && x.shanten === 0 && !x.furiten && x.waits.length > 0 &&
      f.v.legal.some((d) => d.type === 'discard' && d.riichi && kindOfId(f, d.tileId) === x.kind)
    );
  }

  /** judge the move you're about to send, against the plan for `before` */
  judge(before: PlayerView, a: Action): Verdict | null {
    this.update(before);
    const v = this.verdictFor(before, a);
    this.change = null;
    this.verdict = v;
    if (v) v.good ? this.tally.good++ : this.tally.off.push(v.text);
    return v;
  }

  private verdictFor(before: PlayerView, a: Action): Verdict | null {
    const c = this.cache;
    const p = this.plan;
    const bot = chooseBotAction(before);
    if (!c || !p || !bot || c.v !== before) return null;
    const { f, r, pick } = c;
    const bad = (text: string): Verdict => ({ good: false, text });
    const good = (text: string): Verdict => ({ good: true, text });
    const praise = this.praise;
    this.praise = null;

    if (a.type === 'pass') {
      if (bot.type === 'ron') return bad('You could have won: Ron!');
      if (!before.legal.some((x) => x.type === 'pon' || x.type === 'chi')) return null;
      const adv = callAdvice(f, p);
      if (adv.action.type !== 'pass') return bad(`A ${adv.action.type} fit the plan: ${adv.why}`);
      return null;
    }
    if (a.type === 'pon' || a.type === 'chi' || a.type === 'daiminkan') {
      const adv = callAdvice(f, p);
      if (adv.action.type === a.type) return a.type === 'pon' && f.values.includes(before.claim?.tile.kind ?? -1) ? good('Pon: that’s your yaku.') : null;
      if (adv.action.type === 'pass') return bad(`That call went against the plan: ${adv.why}`);
      return null;
    }
    if (a.type !== 'discard' || !r || !pick) return null;
    if (bot.type === 'tsumo') return bad('You could have won: Tsumo!');
    const x = pick;
    const y = r.rated.find((z) => z.kind === kindOfId(f, a.tileId));
    if (!y) return null;
    const t = short(y.kind);
    if (y.kind === x.kind) {
      const riichi = this.riichiOn(f, p, x);
      if (riichi && a.riichi) return good('Riichi: the hand has a yaku now, and a shot at ura dora.');
      if (riichi && !a.riichi && (p.route.key === 'riichi' || p.route.key === 'shape')) return bad('Tenpai with no other yaku: without riichi you can’t win it.');
      if (praise === 'fold' && p.posture === 'fold') return good(`Safe tile: ${safeShort(before, r, y.kind)}`);
      if (praise === 'switch') return good('Good switch: the hand stays fast.');
      return null;
    }
    if (p.posture === 'fold' && y.danger > x.danger + 0.5) return bad(`Risky for a fold: ${riskShort(before, r, y.kind)}. The ${short(x.kind)} was safe: ${safeShort(before, r, x.kind)}`);
    if (y.shanten > x.shanten) return bad(x.shanten === 0 ? `The ${t} broke your tenpai.` : `The ${t} was part of a shape you need; the ${short(x.kind)} wasn’t.`);
    if (y.furiten && !x.furiten) return bad('That leaves you furiten: you threw a tile you wait on. Only tsumo wins now.');
    if (p.posture === 'careful' && y.danger >= SCARY && x.danger < SCARY) return bad(`Careful means no scary tiles you don’t need: ${riskShort(before, r, y.kind)}.`);
    const big = bigger(r, x.kind, y.kind);
    if (big) return bad(`Faster, but cheaper: the ${short(x.kind)} kept a hand worth ${times(big[0].points, big[1].points)}.`);
    if (onRoute(p.route, f, y.kind) && !onRoute(p.route, f, x.kind)) return bad(`The ${t}: ${ON_WHY[p.route.key] ?? 'the plan keeps it.'} The ${short(x.kind)} could go instead.`);
    if (offRoute(p.route, f, x.kind) && !offRoute(p.route, f, y.kind)) return bad(`${p.route.title}: the ${short(x.kind)} goes before the ${t}.`);
    if (Math.round(y.ukeire) < Math.round(x.ukeire) * 0.7) return bad(`Slower: fewer draws help after the ${t} than after the ${short(x.kind)}.`);
    if (r.dora.includes(y.kind) && !r.dora.includes(x.kind)) return bad(`The ${t} was a dora: a han you gave away.`);
    return null;
  }
}

// ---------------------------------------------------------------- groups

/**
 * The hand read as sets: complete sets first, then one pair for the head, then
 * partial sets (pairs, runs missing a tile), as many as the hand has room for
 * (`blocks`: 4 less your melds). Two-sided partials beat edge and middle waits.
 * Loners are left out. With `pairs`, only pairs (seven pairs).
 */
export function shapeGroups(kinds: number[], blocks: number, pairs = false): number[][] {
  const c = countsOf(kinds);
  if (pairs) {
    const out: number[][] = [];
    for (let k = 0; k < 34; k++) if (c[k]! >= 2) out.push([k, k]);
    return out.slice(0, 7);
  }
  let best = { score: -Infinity, parts: [] as number[][] };
  const parts: number[][] = [];
  const go = (k: number, sets: number, partials: number, head: boolean, quality: number) => {
    while (k < 34 && !c[k]) k++;
    if (k === 34) {
      const room = Math.max(0, blocks - sets);
      const score = (2 * sets + Math.min(partials, room) + (head ? 1 : 0)) * 100 + quality - 5 * Math.max(0, partials - room);
      if (score > best.score) best = { score, parts: parts.map((p) => [...p]) };
      return;
    }
    // what's left can add at most 2 per three tiles, and a head: prune hopeless branches
    let rest = 0;
    for (let x = k; x < 34; x++) rest += c[x]!;
    const now = 2 * sets + Math.min(partials, Math.max(0, blocks - sets)) + (head ? 1 : 0);
    if ((now + Math.ceil(rest / 1.5) + 1) * 100 + quality + 3 * rest + 5 < best.score) return;
    const take = (ks: number[], s: number, p: number, h: boolean, q: number) => {
      for (const x of ks) c[x]!--;
      parts.push(ks);
      go(k, s, p, h, q);
      parts.pop();
      for (const x of ks) c[x]!++;
    };
    const r = k % 9;
    const suit = k < 27;
    if (c[k]! >= 3) take([k, k, k], sets + 1, partials, head, quality + 3);
    if (suit && r <= 6 && c[k + 1] && c[k + 2]) take([k, k + 1, k + 2], sets + 1, partials, head, quality + 3);
    if (c[k]! >= 2) {
      if (!head) take([k, k], sets, partials, true, quality + 2);
      take([k, k], sets, partials + 1, head, quality + 1);
    }
    if (suit && r <= 7 && c[k + 1]) take([k, k + 1], sets, partials + 1, head, quality + (r === 0 || r === 7 ? 0 : 2));
    if (suit && r <= 6 && c[k + 2]) take([k, k + 2], sets, partials + 1, head, quality);
    // or leave one k loose
    c[k]!--;
    go(k, sets, partials, head, quality);
    c[k]!++;
  };
  go(0, 0, 0, false, 0);
  return best.parts;
}
