/**
 * A rules-of-thumb riichi bot. It sees only what a player sees (a PlayerView),
 * so it never cheats, and picks one of `view.legal`.
 *
 *  - Wins whenever it can.
 *  - Discards for efficiency: lowest shanten, then most live tiles that improve
 *    the hand (ukeire, counting tiles already visible), then the least valuable
 *    tile (isolated honors / terminals first, dora and red fives kept).
 *  - Riichi as soon as it's closed tenpai on a live wait.
 *  - Calls only with a yaku in hand: pon of a value honor, or open tanyao, and
 *    only when the call gets it closer to tenpai.
 *  - Folds against riichi (and late, heavily-open hands) when it is far from
 *    tenpai: safest tile first (genbutsu, suji, dead honors).
 */

import type { Action, PlayerView, SeatView } from './game/types.js';
import { countsOf, doraFromIndicator, isSimple, isYaochuu, isHonor } from './tiles.js';
import { shanten, shantenStandard } from './shanten.js';

type Discard = Extract<Action, { type: 'discard' }>;

interface Ctx {
  v: PlayerView;
  me: SeatView;
  /** tiles of each kind not visible to us (still possibly in the wall / other hands) */
  unseen: number[];
  dora: Set<number>;
  /** honors whose triplet is a yaku for us (dragons, seat wind, round wind) */
  valueHonors: Set<number>;
  /** the open hand has (or is going for) a yaku that needs all simples */
  openTanyao: boolean;
  threats: { seat: SeatView; weight: number }[];
}

export function chooseBotAction(v: PlayerView): Action | null {
  const legal = v.legal;
  if (legal.length === 0) return null;
  const win = legal.find((a) => a.type === 'tsumo' || a.type === 'ron');
  if (win) return win;
  const me = v.seats.find((s) => s.seat === v.you);
  if (!me?.hand) return legal.find((a) => a.type === 'pass') ?? legal[0]!;
  const c = context(v, me);
  if (legal.some((a) => a.type === 'pass')) return chooseClaim(c, legal);
  return chooseTurn(c, legal);
}

// ---------------------------------------------------------------- context

function context(v: PlayerView, me: SeatView): Ctx {
  const unseen = new Array(34).fill(4);
  const see = (k: number) => (unseen[k] = Math.max(0, unseen[k] - 1));
  for (const t of me.hand!) see(t.kind);
  for (const s of v.seats) {
    for (const d of s.discards) if (d.calledBy == null) see(d.kind);
    for (const m of s.melds) for (const k of m.tiles) see(k);
  }
  for (const i of v.doraIndicators) see(i);

  const seatWind = 27 + ((v.you - v.dealer + 4) % 4);
  const valueHonors = new Set([31, 32, 33, seatWind, v.roundWind]);
  const hasValueMeld = me.melds.some((m) => m.type !== 'chi' && valueHonors.has(m.low));
  const openMelds = me.melds.filter((m) => m.type !== 'ankan');
  const openTanyao = openMelds.length > 0 && !hasValueMeld;

  const threats: Ctx['threats'] = [];
  for (const s of v.seats) {
    if (s.seat === v.you) continue;
    // a riichi tile still open for claims hasn't set `riichi` yet: count it already
    if (s.riichi || s.discards.some((d) => d.riichi)) threats.push({ seat: s, weight: 1 });
    else if (s.melds.filter((m) => m.type !== 'ankan').length >= 3) threats.push({ seat: s, weight: 0.6 });
    else if (s.melds.length >= 2 && v.wallRemaining < 30) threats.push({ seat: s, weight: 0.3 });
  }
  return { v, me, unseen, dora: new Set(v.doraIndicators.map(doraFromIndicator)), valueHonors, openTanyao, threats };
}

/** shanten as this hand must play it: an open hand with no value triplet is going for tanyao */
function sh(c: Ctx, counts: number[], melds: number, openTanyao = c.openTanyao): number {
  if (!openTanyao) return melds === 0 ? shanten(counts, 0) : shantenStandard(counts, melds);
  // terminals/honors can't be part of a tanyao hand: score the hand without them
  const s = counts.map((n, k) => (isSimple(k) ? n : 0));
  return shantenStandard(s, melds);
}

/**
 * Could drawing `k` lower the shanten at all? Only a tile that touches the hand
 * can: the same kind or a suit neighbour within two (standard hands, seven
 * pairs), or any terminal/honour while kokushi is possible. Skipping the rest
 * gives the same answer at a fraction of the shanten calls.
 */
function canHelp(counts: number[], k: number, melds: number): boolean {
  if (counts[k]) return true;
  if (melds === 0 && YAOCHUU.has(k)) return true;
  if (k >= 27) return false;
  const r = k % 9;
  for (let d = -2; d <= 2; d++) {
    if (d === 0 || r + d < 0 || r + d > 8) continue;
    if (counts[k + d]) return true;
  }
  return false;
}
const YAOCHUU = new Set([0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33]);

/** live tiles that would lower shanten from `base` (13-tile counts) */
function ukeire(c: Ctx, counts: number[], melds: number, base: number, openTanyao = c.openTanyao): number {
  let n = 0;
  for (let k = 0; k < 34; k++) {
    if (!c.unseen[k] || counts[k]! >= 4 || !canHelp(counts, k, melds)) continue;
    counts[k]!++;
    if (sh(c, counts, melds, openTanyao) < base) n += c.unseen[k]!;
    counts[k]!--;
  }
  return n;
}

/** how much we'd like to keep a tile kind (higher = keep) */
function keepValue(c: Ctx, counts: number[], k: number): number {
  let v = 0;
  if (c.dora.has(k)) v += 3;
  if (isHonor(k)) {
    if (c.valueHonors.has(k)) v += counts[k]! >= 2 ? 4 : 0.5;
    v -= 1;
    v += (counts[k]! - 1) * 2;
    if (c.unseen[k] === 0 && counts[k]! < 3) v -= 2; // dead: can't grow
  } else {
    const r = (k % 9) + 1;
    v += r === 1 || r === 9 ? 0 : r === 2 || r === 8 ? 0.5 : 1;
    // neighbours make it part of a shape
    for (const d of [-2, -1, 1, 2]) {
      const n = k + d;
      if (n >= 0 && Math.floor(n / 9) === Math.floor(k / 9) && counts[n]! > 0) v += Math.abs(d) === 1 ? 1 : 0.5;
    }
    if (counts[k]! >= 2) v += 1;
  }
  if (c.openTanyao && !isSimple(k)) v -= 3;
  return v;
}

// ---------------------------------------------------------------- danger

/** 0 = perfectly safe, larger = more likely to deal in to `s` */
function dangerVs(c: Ctx, s: SeatView, k: number): number {
  const theirs = new Set(s.discards.map((d) => d.kind));
  if (theirs.has(k)) return 0; // genbutsu (furiten for them)
  if (isHonor(k)) {
    const left = c.unseen[k]!; // copies we can't see
    if (left === 0) return 0.2;
    if (left === 1) return 1;
    return left === 2 ? 3 : 4;
  }
  const r = (k % 9) + 1;
  const suji = (x: number) => x >= 1 && x <= 9 && theirs.has(k - r + x);
  let d: number;
  if (r === 1) d = suji(4) ? 1.5 : 5;
  else if (r === 9) d = suji(6) ? 1.5 : 5;
  else if (r === 2) d = suji(5) ? 2.5 : 7;
  else if (r === 8) d = suji(5) ? 2.5 : 7;
  else if (r === 3) d = suji(6) ? 3 : 8;
  else if (r === 7) d = suji(4) ? 3 : 8;
  else {
    const both = suji(r - 3) && suji(r + 3);
    const one = suji(r - 3) || suji(r + 3);
    d = both ? 3 : one ? 6 : 10;
  }
  // kabe: all 4 of a neighbour visible kills runs through it
  const dead = (x: number) => x >= 1 && x <= 9 && c.unseen[k - r + x] === 0;
  const leftRyanmen = r <= 2 || dead(r - 1) || dead(r - 2); // waits on k from (r-2, r-1)
  const rightRyanmen = r >= 8 || dead(r + 1) || dead(r + 2); // from (r+1, r+2)
  const kanchan = r === 1 || r === 9 || dead(r - 1) || dead(r + 1); // from (r-1, r+1)
  if (leftRyanmen && rightRyanmen && kanchan) d = Math.min(d, 2);
  if (c.dora.has(k)) d *= 1.3;
  return d;
}

function danger(c: Ctx, k: number): number {
  let d = 0;
  for (const t of c.threats) d += t.weight * dangerVs(c, t.seat, k);
  return d;
}

// ---------------------------------------------------------------- own turn

function chooseTurn(c: Ctx, legal: Action[]): Action {
  const { v, me } = c;
  const hand = me.hand!;
  const melds = me.melds.length;
  const counts = countsOf(hand.map((t) => t.kind));

  // nine terminals: abort unless it's close to kokushi
  const kyuushu = legal.find((a) => a.type === 'kyuushu');
  if (kyuushu && new Set(hand.filter((t) => isYaochuu(t.kind)).map((t) => t.kind)).size < 11) return kyuushu;

  const discards = legal.filter((a): a is Discard => a.type === 'discard');
  if (me.riichi || discards.length === 1) return plain(discards[0]!);

  const cur = sh(c, counts, melds);

  // closed kan that doesn't hurt the hand, when nobody threatens
  if (!c.threats.length) {
    for (const a of legal) {
      if (a.type === 'ankan') {
        // a kan of a non-value honor/terminal would wreck an open tanyao
        if (c.openTanyao && !isSimple(a.kind)) continue;
        const after = counts.slice();
        after[a.kind] = 0;
        if (sh(c, after, melds + 1) <= cur && keepsWait(c, after, melds + 1, cur)) return a;
      }
      if (a.type === 'kakan') {
        // the 4th tile may be doing work in a run: only kan it if the hand is no worse
        const after = counts.slice();
        after[a.kind]!--;
        if (sh(c, after, melds) <= cur && keepsWait(c, after, melds, cur)) return a;
      }
    }
  }

  const { fold, scored } = rate(c, discards);
  const pick = scored[0]!;

  // keep a red five when discarding a five
  const ofKind = discards.filter((d) => hand.find((t) => t.id === d.tileId)!.kind === pick.k);
  const choice = ofKind.find((d) => !hand.find((t) => t.id === d.tileId)!.red) ?? ofKind[0]!;

  // riichi on a closed tenpai with a live, non-furiten wait (not when folding)
  if (choice.riichi && pick.s === 0 && pick.u > 0 && !pick.furiten && !fold) return choice;
  return plain(choice);
}

/** one discard kind, as the bot weighs it */
export interface RatedDiscard {
  kind: number;
  /** shanten after throwing it (0 = tenpai) */
  shanten: number;
  /** live tiles that would then improve the hand (0 when not worth counting: a worse shanten while pushing) */
  ukeire: number;
  /** tenpai, but on a wait already in your own discards */
  furiten: boolean;
  /** how much the hand wants to keep this kind (dora, value honors, shape) */
  keep: number;
  /** risk of dealing in to the players who threaten (0 = safe) */
  danger: number;
  /** tenpai after it: the winning kinds */
  waits: number[];
}
export interface DiscardRating {
  /** the hand is folding: safety first */
  fold: boolean;
  /** best first: the bot throws rated[0] */
  rated: RatedDiscard[];
  /** players who threaten, and how much (1 = riichi) */
  threats: { seat: number; weight: number }[];
  /** copies of each kind you can't see */
  unseen: number[];
  dora: number[];
  valueHonors: number[];
}

/**
 * The bot's view of each possible discard on your own turn, best first (the
 * coach explains its hints from this). Null when there is no discard choice.
 */
export function rateDiscards(v: PlayerView): DiscardRating | null {
  const me = v.seats.find((s) => s.seat === v.you);
  const discards = v.legal.filter((a): a is Discard => a.type === 'discard');
  if (!me?.hand || !discards.length) return null;
  const c = context(v, me);
  const { fold, scored } = rate(c, discards);
  const counts = countsOf(me.hand.map((t) => t.kind));
  return {
    fold,
    rated: scored.map((x) => {
      counts[x.k]!--;
      const w = x.s === 0 ? waits(c, counts, me.melds.length) : [];
      counts[x.k]!++;
      return { kind: x.k, shanten: x.s, ukeire: x.u, furiten: x.furiten, keep: x.keep, danger: x.danger, waits: w };
    }),
    threats: c.threats.map((t) => ({ seat: t.seat.seat, weight: t.weight })),
    unseen: c.unseen,
    dora: [...c.dora],
    valueHonors: [...c.valueHonors],
  };
}

interface Scored { k: number; s: number; u: number; furiten: boolean; keep: number; danger: number }

/** score each distinct discard kind (shanten first, then where it can matter ukeire), best first */
function rate(c: Ctx, discards: Discard[]): { fold: boolean; scored: Scored[] } {
  const { v, me } = c;
  const hand = me.hand!;
  const melds = me.melds.length;
  const counts = countsOf(hand.map((t) => t.kind));
  const kinds = [...new Set(discards.map((d) => hand.find((t) => t.id === d.tileId)!.kind))];
  const shantens = kinds.map((k) => {
    counts[k]!--;
    const s = sh(c, counts, melds);
    counts[k]!++;
    return s;
  });

  // push or fold?
  const best = Math.min(...shantens);
  const threat = c.threats.reduce((a, t) => a + t.weight, 0);
  const fold =
    threat >= 1 ? best >= 2 || (best === 1 && v.wallRemaining < 40) : threat > 0 && best >= 2 && v.wallRemaining < 25;

  const scored: Scored[] = kinds.map((k, i) => {
    const s = shantens[i]!;
    counts[k]!--;
    // when pushing, a worse shanten never wins the sort: skip its ukeire
    const u = fold || s === best ? ukeire(c, counts, melds, s) : 0;
    const furiten = s === 0 && waits(c, counts, melds).some((w) => me.discards.some((d) => d.kind === w));
    counts[k]!++;
    // a lone red five is worth a han: don't throw it for a tie
    const red = hand.some((t) => t.kind === k && t.red) && !hand.some((t) => t.kind === k && !t.red);
    return { k, s, u: furiten ? u * 0.3 : u, furiten, keep: keepValue(c, counts, k) + (red ? 3 : 0), danger: danger(c, k) * (red ? 1.3 : 1) };
  });

  if (fold) {
    scored.sort((a, b) => a.danger - b.danger || a.s - b.s || b.u - a.u || a.keep - b.keep);
  } else {
    // efficiency first; among close options, shy away from dangerous tiles
    scored.sort(
      (a, b) =>
        a.s - b.s ||
        b.u - b.danger * threat * 2 - (a.u - a.danger * threat * 2) ||
        a.keep - b.keep,
    );
  }
  return { fold, scored };
}

/** a tenpai hand (13 tiles, or 14 for after-the-fact checks) still has a wait after a kan */
function keepsWait(c: Ctx, after: number[], melds: number, cur: number): boolean {
  return cur > 0 || waits(c, after, melds).length > 0;
}

const plain = (d: Discard): Discard => ({ type: 'discard', seat: d.seat, tileId: d.tileId });

function waits(c: Ctx, counts: number[], melds: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < 34; k++) {
    if (counts[k]! >= 4) continue;
    counts[k]!++;
    if (sh(c, counts, melds) === -1) out.push(k);
    counts[k]!--;
  }
  return out;
}

// ---------------------------------------------------------------- claims

function chooseClaim(c: Ctx, legal: Action[]): Action {
  const pass = legal.find((a) => a.type === 'pass')!;
  const { v, me } = c;
  if (me.riichi || !v.claim) return pass;
  const k = v.claim.tile.kind;
  const hand = me.hand!;
  const counts = countsOf(hand.map((t) => t.kind));
  const melds = me.melds.length;
  const closed = me.melds.every((m) => m.type === 'ankan');
  const cur = sh(c, counts, melds);
  if (c.threats.some((t) => t.weight >= 1) && cur >= 1) return pass;

  let best: { a: Action; s: number; u: number } | null = null;
  for (const a of legal) {
    let used: number[];
    if (a.type === 'pon') used = [k, k];
    else if (a.type === 'chi') used = a.tiles;
    else continue;

    // a yaku after the call: a value triplet, already-set value meld, or all simples
    const valuePon = a.type === 'pon' && c.valueHonors.has(k);
    const after = counts.slice();
    for (const u of used) after[u]!--;
    let mode: 'value' | 'tanyao' | null = null;
    if (valuePon || (!closed && !c.openTanyao)) mode = 'value';
    else if (isSimple(k) && used.every(isSimple) && me.melds.every((m) => m.tiles.every(isSimple))) {
      // only commit to open tanyao with few terminals/honors left to shed
      const junk = after.reduce((n, x, i) => n + (isSimple(i) ? 0 : x), 0);
      if (junk <= 2 || c.openTanyao) mode = 'tanyao';
    }
    if (!mode) continue;
    // a closed hand only opens for a value pon, or a tanyao that's moving fast
    if (closed && mode === 'tanyao' && cur >= 4) continue;

    const ot = mode === 'tanyao';
    // best discard after the call
    let s = 9;
    let u = 0;
    for (let d = 0; d < 34; d++) {
      if (!after[d]) continue;
      if (a.type === 'chi' && isKuikae(k, used, d)) continue;
      if (a.type === 'pon' && d === k) continue;
      after[d]!--;
      const ss = sh(c, after, melds + 1, ot);
      const uu = ukeire(c, after, melds + 1, ss, ot);
      if (ss < s || (ss === s && uu > u)) [s, u] = [ss, uu];
      after[d]!++;
    }
    const beforeU = ukeire(c, counts, melds, cur);
    const better = s < cur || (valuePon && s <= cur) || (s === cur && u > beforeU * 1.5 && !closed);
    if (better && (!best || s < best.s || (s === best.s && u > best.u))) best = { a, s, u };
  }
  return best?.a ?? pass;
}

/** discarding `d` right after chi-ing `k` with `used` would be swap-calling */
function isKuikae(k: number, used: number[], d: number): boolean {
  if (d === k) return true;
  const lo = Math.min(k, ...used);
  const hi = Math.max(k, ...used);
  if (Math.floor(lo / 9) !== Math.floor(d / 9)) return false;
  // the tile on the far end of the run the called tile completed (e.g. chi 3 with 45 -> 6)
  return (k === lo && d === hi + 1 && hi % 9 !== 8) || (k === hi && d === lo - 1 && lo % 9 !== 0);
}
