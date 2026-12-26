/**
 * Hand scorer (v0).
 *
 * Covers: full fu calculation, the common/standard yaku, dora/aka/ura-dora,
 * the major yakuman, and the Tenhou points table (no kiriage mangan).
 * Rarer edge cases (kokushi-13-wait double, suuankou-tanki double, pure chuuren,
 * nagashi mangan, pao) are intentionally simplified and flagged; the corpus
 * harness is what drives this toward full tournament coverage.
 *
 * Scoring strategy: enumerate every decomposition and every valid winning-tile
 * placement, score each, and keep the highest-scoring interpretation.
 */

import {
  isHonor,
  isDragon,
  isWind,
  isTerminal,
  isYaochuu,
  isSimple,
  isSuited,
  suitOf,
  rankOf,
  doraFromIndicator,
} from './tiles.js';
import {
  decomposeStandard,
  isChiitoitsu,
  isKokushi,
  chiitoitsuParts,
} from './agari.js';
import type {
  ScoreInput,
  ScoreResult,
  Yaku,
  DecompPart,
  CalledMeld,
  Payments,
} from './types.js';

const GREEN_KINDS = new Set([19, 20, 21, 23, 25, 32]); // 2s,3s,4s,6s,8s,hatsu

interface Part extends DecompPart {}

function meldToPart(m: CalledMeld): Part {
  switch (m.type) {
    case 'chi':
      return { type: 'shuntsu', tile: m.low, open: true };
    case 'pon':
      return { type: 'kotsu', tile: m.low, open: true };
    case 'ankan':
      return { type: 'kantsu', tile: m.low, open: false, closedKan: true };
    case 'minkan':
      return { type: 'kantsu', tile: m.low, open: true };
  }
}

function isTripletLike(p: Part): boolean {
  return p.type === 'kotsu' || p.type === 'kantsu';
}

/** Does a set/pair contain a yaochuu tile? */
function partHasYaochuu(p: Part): boolean {
  if (p.type === 'shuntsu') {
    return rankOf(p.tile) === 1 || rankOf(p.tile) === 7; // 123 or 789
  }
  return isYaochuu(p.tile);
}
function partHasTerminal(p: Part): boolean {
  if (p.type === 'shuntsu') return rankOf(p.tile) === 1 || rankOf(p.tile) === 7;
  return isTerminal(p.tile);
}
function partHasHonor(p: Part): boolean {
  return p.type !== 'shuntsu' && isHonor(p.tile);
}

/** Expand a part into its individual tile kinds. */
function partTiles(p: Part): number[] {
  switch (p.type) {
    case 'shuntsu':
      return [p.tile, p.tile + 1, p.tile + 2];
    case 'kotsu':
      return [p.tile, p.tile, p.tile];
    case 'kantsu':
      return [p.tile, p.tile, p.tile, p.tile];
    case 'pair':
      return [p.tile, p.tile];
  }
}

function ceil100(n: number): number {
  return Math.ceil(n / 100) * 100;
}

type WaitShape = 'ryanmen' | 'kanchan' | 'penchan' | 'tanki' | 'shanpon';

interface Eval {
  yaku: Yaku[];
  han: number;
  fu: number;
  yakuman: number;
}

export function scoreHand(input: ScoreInput): ScoreResult {
  const dealer = input.seatWind === 27; // East seat
  const menzen = input.melds.every((m) => m.type === 'ankan');
  const tsumo = input.winType === 'tsumo';
  const kuitan = input.kuitan ?? true;

  // full-hand kind counts (concealed + melds), for dora counting + global yaku
  const fullCounts = input.concealed.slice();
  for (const m of input.melds) {
    for (const t of m.tiles) fullCounts[t]!++;
  }

  const best = chooseBest(input, { dealer, menzen, tsumo, kuitan, fullCounts });

  if (!best) {
    return {
      agari: false,
      yaku: [],
      han: 0,
      fu: 0,
      yakuman: 0,
      points: 0,
      payments: { riichiSticks: 0 },
      dealer,
      limit: '',
    };
  }

  const payments = computePayments(best, input, dealer, tsumo);
  const points =
    (payments.ron ?? 0) +
    (payments.tsumoEach ?? 0) * (dealer ? 3 : 2) +
    (payments.tsumoDealer ?? 0) +
    payments.riichiSticks;

  return {
    agari: true,
    yaku: best.yaku,
    han: best.han,
    fu: best.fu,
    yakuman: best.yakuman,
    points,
    payments,
    dealer,
    limit: limitLabel(best),
  };
}

interface Ctx {
  dealer: boolean;
  menzen: boolean;
  tsumo: boolean;
  kuitan: boolean;
  fullCounts: number[];
}

function chooseBest(input: ScoreInput, ctx: Ctx): Eval | null {
  const candidates: Eval[] = [];

  // --- Yakuman via kokushi (special shape) ---
  if (ctx.menzen && input.melds.length === 0 && isKokushi(input.concealed)) {
    // 13-wait (juusan menmachi): the winning tile is the one that paired up
    const thirteenWait = input.concealed[input.winTile] === 2;
    const yaku: Yaku[] = [
      { name: thirteenWait ? 'Kokushi musou juusan menmachi' : 'Kokushi musou', han: thirteenWait && input.doubleYakuman ? 26 : 13, yakuman: true },
    ];
    // kokushi can also be a first-draw win
    if (input.tenhou) yaku.push({ name: 'Tenhou', han: 13, yakuman: true });
    if (input.chiihou) yaku.push({ name: 'Chiihou', han: 13, yakuman: true });
    const mult = yaku.reduce((n, y) => n + y.han / 13, 0);
    candidates.push({ yaku, han: 13 * mult, fu: 0, yakuman: mult });
  }

  // --- Chiitoitsu ---
  if (ctx.menzen && input.melds.length === 0 && isChiitoitsu(input.concealed)) {
    const parts = chiitoitsuParts(input.concealed);
    const e = evaluate(parts, pickWinPart(parts, input.winTile, 'tanki'), input, ctx, true);
    if (e) candidates.push(e);
  }

  // --- Standard decompositions ---
  const requiredSets = 4 - input.melds.length;
  const meldParts = input.melds.map(meldToPart);
  for (const decomp of decomposeStandard(input.concealed, requiredSets)) {
    const parts = [...meldParts, ...decomp];
    // try each concealed part that can hold the winning tile as the completing wait
    for (const win of winPlacements(decomp, input.winTile)) {
      const e = evaluate(parts, win, input, ctx, false);
      if (e) candidates.push(e);
    }
  }

  if (candidates.length === 0) return null;
  // prefer yakuman, then higher han, then higher fu
  candidates.sort((a, b) => {
    if (b.yakuman !== a.yakuman) return b.yakuman - a.yakuman;
    const ap = a.han * 1000 + a.fu;
    const bp = b.han * 1000 + b.fu;
    return bp - ap;
  });
  return candidates[0]!;
}

interface WinPlacement {
  partIndex: number; // index into the full parts array (meldParts first)
  shape: WaitShape;
}

/** Candidate placements of the winning tile within the concealed decomposition. */
function winPlacements(decomp: Part[], winTile: number): WinPlacement[] {
  const out: WinPlacement[] = [];
  // decomp parts are appended after meldParts; caller offsets by meldCount.
  // We return indices relative to decomp here and fix up in evaluate via a marker.
  decomp.forEach((p, i) => {
    if (p.type === 'pair' && p.tile === winTile) {
      out.push({ partIndex: i, shape: 'tanki' });
    } else if (isTripletLike(p) && p.tile === winTile) {
      out.push({ partIndex: i, shape: 'shanpon' });
    } else if (p.type === 'shuntsu') {
      const run = [p.tile, p.tile + 1, p.tile + 2];
      if (run.includes(winTile)) {
        out.push({ partIndex: i, shape: waitOfShuntsu(p.tile, winTile) });
      }
    }
  });
  // mark that these indices are into decomp (not full) via negative encoding handled in evaluate
  return out.map((w) => ({ ...w, partIndex: w.partIndex + MELD_OFFSET_MARKER }));
}

// placements from winPlacements are decomp-relative; evaluate adds meldParts.length
const MELD_OFFSET_MARKER = 0; // kept 0; evaluate resolves using meld count

function pickWinPart(parts: Part[], winTile: number, shape: WaitShape): WinPlacement {
  const idx = parts.findIndex((p) => p.tile === winTile);
  return { partIndex: idx < 0 ? 0 : idx, shape };
}

function waitOfShuntsu(low: number, winTile: number): WaitShape {
  const lowRank = rankOf(low);
  if (winTile === low + 1) return 'kanchan';
  // penchan: 1-2 waiting 3  (low rank 1, win = low+2) or 7-8-9 waiting 7 (low rank 7, win = low)
  if (lowRank === 1 && winTile === low + 2) return 'penchan';
  if (lowRank === 7 && winTile === low) return 'penchan';
  return 'ryanmen';
}

function evaluate(
  parts: Part[],
  win: WinPlacement,
  input: ScoreInput,
  ctx: Ctx,
  isChiitoi: boolean,
): Eval | null {
  // resolve win index: for standard, placements are decomp-relative; add meld count
  const meldCount = input.melds.length;
  const winIndex = isChiitoi ? win.partIndex : win.partIndex + meldCount;

  const yaku: Yaku[] = [];

  // ----- yakuman -----
  // seven pairs can still be tenhou/chiihou, or tsuuiisou (the seven honors)
  const ym = isChiitoi ? chiitoiYakuman(parts, input) : detectYakuman(parts, input, ctx, winIndex, win.shape);
  if (ym.length) {
    const mult = ym.reduce((s, y) => s + y.han / 13, 0);
    return { yaku: ym, han: 13 * mult, fu: 0, yakuman: mult };
  }

  // ----- fu -----
  const fu = isChiitoi
    ? 25
    : computeFu(parts, input, ctx, winIndex, win.shape);

  // ----- normal yaku -----
  collectYaku(yaku, parts, input, ctx, winIndex, win.shape, isChiitoi);

  const yakuHan = yaku.reduce((s, y) => s + y.han, 0);
  if (yakuHan === 0) {
    // no yaku: not a valid (scoreable) win even with dora
    return null;
  }

  // ----- dora (only counts once a yaku exists) — listed separately -----
  const d = countDora(input, ctx);
  if (d.dora > 0) yaku.push({ name: 'Dora', han: d.dora });
  if (d.aka > 0) yaku.push({ name: 'Aka dora', han: d.aka });
  if (d.ura > 0) yaku.push({ name: 'Ura dora', han: d.ura });
  const doraHan = d.dora + d.aka + d.ura;

  const han = yakuHan + doraHan;
  return { yaku, han, fu, yakuman: 0 };
}

function computeFu(
  parts: Part[],
  input: ScoreInput,
  ctx: Ctx,
  winIndex: number,
  shape: WaitShape,
): number {
  let fu = 20; // base

  // pinfu check first (affects tsumo fu)
  const pinfu = isPinfu(parts, input, ctx, shape);

  if (ctx.menzen && input.winType === 'ron') fu += 10; // menzen ron
  if (ctx.tsumo && !pinfu) fu += 2; // tsumo (not pinfu)

  parts.forEach((p, i) => {
    if (p.type === 'pair') {
      // yakuhai pair fu
      if (isDragon(p.tile)) fu += 2;
      if (p.tile === input.roundWind) fu += 2;
      if (p.tile === input.seatWind) fu += 2; // double wind => +4 total
      return;
    }
    if (p.type === 'shuntsu') return;
    // triplet/kan fu
    const yao = isYaochuu(p.tile);
    const isWinHere = i === winIndex && shape === 'shanpon';
    let open = p.open;
    if (isWinHere && input.winType === 'ron') open = true; // ron shanpon => minkou
    if (p.type === 'kantsu') {
      if (p.closedKan) fu += yao ? 32 : 16;
      else fu += yao ? 16 : 8;
    } else {
      // kotsu
      if (open) fu += yao ? 4 : 2;
      else fu += yao ? 8 : 4;
    }
  });

  // wait fu
  if (shape === 'kanchan' || shape === 'penchan' || shape === 'tanki') fu += 2;

  if (pinfu) {
    // pinfu fu is fixed: menzen ron 30, tsumo 20 (already produced by the 0-fu shape)
    return ctx.tsumo ? 20 : 30;
  }

  // open all-sequence ron that totals 20 => bump to 30 (open pinfu-shape)
  if (!ctx.menzen && fu === 20) fu = 30;

  return Math.ceil(fu / 10) * 10;
}

function isPinfu(parts: Part[], input: ScoreInput, ctx: Ctx, shape: WaitShape): boolean {
  if (!ctx.menzen) return false;
  if (input.melds.length > 0) return false; // any kan/call disqualifies
  if (shape !== 'ryanmen') return false;
  for (const p of parts) {
    if (p.type === 'kotsu' || p.type === 'kantsu') return false;
    if (p.type === 'pair') {
      if (isDragon(p.tile)) return false;
      if (p.tile === input.roundWind) return false;
      if (p.tile === input.seatWind) return false;
    }
  }
  return true;
}

function collectYaku(
  yaku: Yaku[],
  parts: Part[],
  input: ScoreInput,
  ctx: Ctx,
  winIndex: number,
  shape: WaitShape,
  isChiitoi: boolean,
): void {
  const add = (name: string, han: number) => yaku.push({ name, han });
  const openAdj = (closedHan: number) => (ctx.menzen ? closedHan : closedHan - 1);

  // situational
  if (input.doubleRiichi) add('Double riichi', 2);
  else if (input.riichi) add('Riichi', 1);
  if (input.ippatsu) add('Ippatsu', 1);
  if (ctx.menzen && ctx.tsumo) add('Menzen tsumo', 1);
  if (input.haitei) add('Haitei', 1);
  if (input.houtei) add('Houtei', 1);
  if (input.rinshan) add('Rinshan kaihou', 1);
  if (input.chankan) add('Chankan', 1);

  if (isChiitoi) {
    add('Chiitoitsu', 2);
    // chiitoi can still be tanyao / honitsu / chinitsu / honroutou
    if (allSimple(parts) && (ctx.menzen || ctx.kuitan)) add('Tanyao', 1);
    flushSuitYaku(yaku, parts, ctx, openAdj);
    if (allYaochuu(parts)) add('Honroutou', 2);
    return;
  }

  // pinfu
  if (isPinfu(parts, input, ctx, shape)) add('Pinfu', 1);

  // tanyao
  if (allSimple(parts)) {
    if (ctx.menzen || ctx.kuitan) add('Tanyao', 1);
  }

  // yakuhai
  for (const p of parts) {
    if (!isTripletLike(p)) continue;
    if (isDragon(p.tile)) add(`Yakuhai (${dragonName(p.tile)})`, 1);
    if (p.tile === input.roundWind) add('Yakuhai (round wind)', 1);
    if (p.tile === input.seatWind) add('Yakuhai (seat wind)', 1);
  }

  // iipeikou / ryanpeikou (menzen only)
  if (ctx.menzen) {
    const groups = new Map<number, number>();
    for (const p of parts) {
      if (p.type === 'shuntsu') groups.set(p.tile, (groups.get(p.tile) ?? 0) + 1);
    }
    let pairs = 0;
    for (const n of groups.values()) pairs += Math.floor(n / 2);
    if (pairs >= 2) add('Ryanpeikou', 3);
    else if (pairs === 1) add('Iipeikou', 1);
  }

  // sanshoku doujun
  if (hasSanshokuDoujun(parts)) add('Sanshoku doujun', openAdj(2));
  // sanshoku doukou
  if (hasSanshokuDoukou(parts)) add('Sanshoku doukou', 2);
  // ittsuu
  if (hasIttsuu(parts)) add('Ittsuu', openAdj(2));

  // chanta / junchan
  const everyHasYao = parts.every(partHasYaochuu);
  const anyHonor = parts.some(partHasHonor);
  const anyShuntsu = parts.some((p) => p.type === 'shuntsu');
  if (everyHasYao && anyShuntsu) {
    const everyHasTerminal = parts.every(partHasTerminal);
    if (everyHasTerminal && !anyHonor) add('Junchan', openAdj(3));
    else add('Chanta', openAdj(2));
  }

  // toitoi
  const allTriplets = parts.every((p) => p.type !== 'shuntsu');
  if (allTriplets) add('Toitoi', 2);

  // sanankou
  if (countAnkou(parts, input, winIndex, shape) >= 3) add('Sanankou', 2);

  // sankantsu
  const kans = parts.filter((p) => p.type === 'kantsu').length;
  if (kans === 3) add('Sankantsu', 2);

  // shousangen
  if (hasShousangen(parts)) add('Shousangen', 2);

  // honroutou
  if (allYaochuu(parts) && allTriplets) add('Honroutou', 2);

  // honitsu / chinitsu
  flushSuitYaku(yaku, parts, ctx, openAdj);
}

function flushSuitYaku(
  yaku: Yaku[],
  parts: Part[],
  ctx: Ctx,
  openAdj: (n: number) => number,
): void {
  const suits = new Set<string>();
  let hasHonor = false;
  for (const p of parts) {
    for (const t of partTiles(p)) {
      if (isHonor(t)) hasHonor = true;
      else suits.add(suitOf(t));
    }
  }
  if (suits.size === 1) {
    if (hasHonor) yaku.push({ name: 'Honitsu', han: openAdj(3) });
    else yaku.push({ name: 'Chinitsu', han: openAdj(6) });
  }
}

// ---- yaku helpers ----

function allSimple(parts: Part[]): boolean {
  return parts.every((p) => partTiles(p).every(isSimple));
}
function allYaochuu(parts: Part[]): boolean {
  return parts.every((p) => partTiles(p).every(isYaochuu));
}

function dragonName(kind: number): string {
  return kind === 31 ? 'haku' : kind === 32 ? 'hatsu' : 'chun';
}

function hasSanshokuDoujun(parts: Part[]): boolean {
  const byRank = new Map<number, Set<string>>();
  for (const p of parts) {
    if (p.type !== 'shuntsu') continue;
    const r = rankOf(p.tile);
    const s = suitOf(p.tile);
    if (!byRank.has(r)) byRank.set(r, new Set());
    byRank.get(r)!.add(s);
  }
  for (const set of byRank.values()) {
    if (set.has('m') && set.has('p') && set.has('s')) return true;
  }
  return false;
}

function hasSanshokuDoukou(parts: Part[]): boolean {
  const byRank = new Map<number, Set<string>>();
  for (const p of parts) {
    if (!isTripletLike(p) || !isSuited(p.tile)) continue;
    const r = rankOf(p.tile);
    const s = suitOf(p.tile);
    if (!byRank.has(r)) byRank.set(r, new Set());
    byRank.get(r)!.add(s);
  }
  for (const set of byRank.values()) {
    if (set.has('m') && set.has('p') && set.has('s')) return true;
  }
  return false;
}

function hasIttsuu(parts: Part[]): boolean {
  const bySuit = new Map<string, Set<number>>();
  for (const p of parts) {
    if (p.type !== 'shuntsu') continue;
    const s = suitOf(p.tile);
    if (!bySuit.has(s)) bySuit.set(s, new Set());
    bySuit.get(s)!.add(rankOf(p.tile)); // low rank 1,4,7
  }
  for (const set of bySuit.values()) {
    if (set.has(1) && set.has(4) && set.has(7)) return true;
  }
  return false;
}

function countAnkou(parts: Part[], input: ScoreInput, winIndex: number, shape: WaitShape): number {
  let n = 0;
  parts.forEach((p, i) => {
    if (!isTripletLike(p)) return;
    if (p.open) return; // called pon / open kan
    // closed kan counts as ankou; concealed kotsu counts unless it's the ron-completed one
    if (p.type === 'kantsu') {
      n++;
      return;
    }
    if (i === winIndex && shape === 'shanpon' && input.winType === 'ron') return; // minkou
    n++;
  });
  return n;
}

function hasShousangen(parts: Part[]): boolean {
  let dragonTriplets = 0;
  let dragonPair = false;
  for (const p of parts) {
    if (isTripletLike(p) && isDragon(p.tile)) dragonTriplets++;
    if (p.type === 'pair' && isDragon(p.tile)) dragonPair = true;
  }
  return dragonTriplets === 2 && dragonPair;
}

// ---- yakuman ----

/** the yakuman a seven-pairs hand can be */
function chiitoiYakuman(parts: Part[], input: ScoreInput): Yaku[] {
  const out: Yaku[] = [];
  if (input.tenhou) out.push({ name: 'Tenhou', han: 13, yakuman: true });
  if (input.chiihou) out.push({ name: 'Chiihou', han: 13, yakuman: true });
  if (parts.every((p) => isHonor(p.tile))) out.push({ name: 'Tsuuiisou', han: 13, yakuman: true });
  return out;
}

function detectYakuman(
  parts: Part[],
  input: ScoreInput,
  ctx: Ctx,
  winIndex: number,
  shape: WaitShape,
): Yaku[] {
  const out: Yaku[] = [];
  const triplets = parts.filter(isTripletLike);

  // tenhou / chiihou
  if (input.tenhou) out.push({ name: 'Tenhou', han: 13, yakuman: true });
  if (input.chiihou) out.push({ name: 'Chiihou', han: 13, yakuman: true });

  // daisangen
  const dragonTriplets = triplets.filter((p) => isDragon(p.tile)).length;
  if (dragonTriplets === 3) out.push({ name: 'Daisangen', han: 13, yakuman: true });

  // suushii
  const windTriplets = triplets.filter((p) => isWind(p.tile)).length;
  const windPair = parts.some((p) => p.type === 'pair' && isWind(p.tile));
  if (windTriplets === 4) out.push({ name: 'Daisuushii', han: input.doubleYakuman ? 26 : 13, yakuman: true });
  else if (windTriplets === 3 && windPair) out.push({ name: 'Shousuushii', han: 13, yakuman: true });

  // tsuuiisou (all honors)
  if (parts.every((p) => partTiles(p).every(isHonor))) {
    out.push({ name: 'Tsuuiisou', han: 13, yakuman: true });
  }
  // chinroutou (all terminals)
  if (parts.every((p) => partTiles(p).every((t) => isTerminal(t)))) {
    out.push({ name: 'Chinroutou', han: 13, yakuman: true });
  }
  // ryuuiisou
  if (parts.every((p) => partTiles(p).every((t) => GREEN_KINDS.has(t)))) {
    out.push({ name: 'Ryuuiisou', han: 13, yakuman: true });
  }
  // suuankou (tanki wait = double)
  if (ctx.menzen && countAnkou(parts, input, winIndex, shape) === 4) {
    const tanki = parts[winIndex]?.type === 'pair' && shape === 'tanki';
    out.push({ name: tanki ? 'Suuankou tanki' : 'Suuankou', han: tanki && input.doubleYakuman ? 26 : 13, yakuman: true });
  }
  // suukantsu
  if (parts.filter((p) => p.type === 'kantsu').length === 4) {
    out.push({ name: 'Suukantsu', han: 13, yakuman: true });
  }
  // chuuren poutou (concealed chinitsu nine-gates; pure 9-wait = double)
  if (ctx.menzen && input.melds.length === 0 && isChuuren(ctx.fullCounts)) {
    const pure = isPureChuuren(ctx.fullCounts, input.winTile);
    out.push({ name: pure ? 'Junsei chuuren poutou' : 'Chuuren poutou', han: pure && input.doubleYakuman ? 26 : 13, yakuman: true });
  }

  return out;
}

/** Pure nine gates: removing the winning tile leaves exactly 1112345678999. */
function isPureChuuren(fullCounts: number[], winKind: number): boolean {
  const c = fullCounts.slice();
  if (c[winKind]! < 1) return false;
  c[winKind]!--;
  for (const base of [0, 9, 18]) {
    const need = [3, 1, 1, 1, 1, 1, 1, 1, 3];
    let ok = true;
    for (let r = 0; r < 9; r++) if (c[base + r]! !== need[r]!) ok = false;
    if (ok) return true;
  }
  return false;
}

function isChuuren(fullCounts: number[]): boolean {
  // single suit, pattern 3-1-1-1-1-1-1-1-3 plus one extra
  for (const base of [0, 9, 18]) {
    let total = 0;
    let ok = true;
    for (let r = 0; r < 9; r++) total += fullCounts[base + r]!;
    if (total !== 14) continue;
    // honors and other suits must be empty
    let other = 0;
    for (let k = 0; k < 34; k++) {
      if (k < base || k >= base + 9) other += fullCounts[k]!;
    }
    if (other !== 0) continue;
    const need = [3, 1, 1, 1, 1, 1, 1, 1, 3];
    for (let r = 0; r < 9; r++) {
      if (fullCounts[base + r]! < need[r]!) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

// ---- dora ----

function countDora(input: ScoreInput, ctx: Ctx): { dora: number; aka: number; ura: number } {
  let dora = 0;
  for (const ind of input.doraIndicators) dora += ctx.fullCounts[doraFromIndicator(ind)]!;
  let ura = 0;
  if (input.riichi || input.doubleRiichi) {
    for (const ind of input.uraIndicators ?? []) ura += ctx.fullCounts[doraFromIndicator(ind)]!;
  }
  return { dora, aka: input.aka ?? 0, ura };
}

// ---- points ----

function basePoints(e: HandValue): number {
  if (e.yakuman > 0) return 8000 * e.yakuman;
  const { han, fu } = e;
  if (han >= 13) return 8000; // kazoe yakuman
  if (han >= 11) return 6000; // sanbaiman
  if (han >= 8) return 4000; // baiman
  if (han >= 6) return 3000; // haneman
  if (han === 5) return 2000; // mangan
  const raw = fu * Math.pow(2, 2 + han);
  return Math.min(raw, 2000); // cap at mangan (Tenhou: no kiriage below this)
}

/** what a hand is worth, whatever its tiles */
export type HandValue = Pick<Eval, 'han' | 'fu' | 'yakuman'>;

/** What each player pays for a hand of this value, honba and sticks apart. */
export function paymentsFor(v: HandValue, dealer: boolean, tsumo: boolean): Omit<Payments, 'riichiSticks'> {
  const base = basePoints(v);
  if (!tsumo) return { ron: ceil100(base * (dealer ? 6 : 4)) };
  return dealer ? { tsumoEach: ceil100(base * 2) } : { tsumoEach: ceil100(base), tsumoDealer: ceil100(base * 2) };
}

export function limitLabel(e: HandValue): string {
  if (e.yakuman > 0) {
    const names = ['', 'Yakuman', 'Double yakuman', 'Triple yakuman', 'Quad yakuman'];
    return names[e.yakuman] ?? `${e.yakuman}x yakuman`;
  }
  const b = basePoints(e);
  if (e.han >= 13) return 'Kazoe yakuman';
  if (b === 6000) return 'Sanbaiman';
  if (b === 4000) return 'Baiman';
  if (b === 3000) return 'Haneman';
  if (b === 2000) return 'Mangan';
  return '';
}

function computePayments(e: Eval, input: ScoreInput, dealer: boolean, tsumo: boolean): Payments {
  const honba = input.honba ?? 0;
  const p = paymentsFor(e, dealer, tsumo);
  const out: Payments = { riichiSticks: (input.riichiSticks ?? 0) * 1000 };
  if (p.ron !== undefined) out.ron = p.ron + honba * 300;
  if (p.tsumoEach !== undefined) out.tsumoEach = p.tsumoEach + honba * 100;
  if (p.tsumoDealer !== undefined) out.tsumoDealer = p.tsumoDealer + honba * 100;
  return out;
}
