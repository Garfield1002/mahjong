/**
 * Hand groups: the player taps tiles together into little sets ("these two 5p
 * are a pair", "this 4-5s wants 3s or 6s"). A group is purely a client-side
 * planning aid:
 *  - its tiles sit next to each other in the hand,
 *  - its tiles are protected from discarding until ungrouped,
 *  - we read its intent (what tile would complete it, via pon or chi),
 *    count how many of those are still live and the odds of drawing one,
 *  - the player may arm the suggested call so it fires automatically when the
 *    tile is discarded (see auto.ts),
 *  - a drawn tile that completes a group joins it automatically.
 */

import { writable, get } from 'svelte/store';
import type { Action, PlayerView, TileView } from '@mahjong/engine';

export interface Group {
  id: number;
  color: string;
  /** tile ids in the hand */
  tiles: number[];
  /** suggested call armed by the player: fires on a matching claim window */
  armed: boolean;
  /** made by the tactics coach: a reading of the hand, not a promise to keep
   *  it (its tiles can be thrown); edit it and it becomes yours */
  coach?: boolean;
}

export const GROUP_COLORS = ['#3fd0c9', '#f0a33a', '#d46ee8', '#8fd14f', '#5b9cff', '#ff6b8a'];

export const groups = writable<Group[]>([]);
/** the group being edited: taps on tiles toggle membership in it */
export const activeGroup = writable<number | null>(null);
/** a tile the player just tried to discard while grouped (for a shake + hint) */
export const blockedDiscard = writable<number | null>(null);

let nextId = 1;

// ---------------------------------------------------------------- tile shapes

const suited = (k: number) => k < 27;
const suitBase = (k: number) => Math.floor(k / 9) * 9;
const rank = (k: number) => (k % 9) + 1; // 1..9 for suited kinds

/** true if `kinds` (any order) is a complete set: a triplet or a run of 3 */
export function isSet(kinds: number[]): boolean {
  if (kinds.length !== 3) return false;
  const [a, b, c] = [...kinds].sort((x, y) => x - y) as [number, number, number];
  if (a === b && b === c) return true;
  return suited(a) && suitBase(a) === suitBase(c) && b === a + 1 && c === b + 1;
}

export type CallKind = 'pon' | 'chi';

export interface Intent {
  /** complete set: nothing wanted */
  complete: boolean;
  /** the kinds that would complete the group */
  wants: number[];
  /** how the group could take a wanted tile off a discard */
  call?: CallKind;
}

/**
 * Read what a group is "for": a pair wants its third (pon), a two-tile partial
 * run wants its missing neighbour(s) (chi: ryanmen, kanchan, penchan).
 */
export function intentOf(kinds: number[]): Intent {
  if (isSet(kinds)) return { complete: true, wants: [] };
  if (kinds.length === 4 && kinds.every((k) => k === kinds[0])) return { complete: true, wants: [] };
  if (kinds.length !== 2) return { complete: false, wants: [] };
  const [a, b] = [...kinds].sort((x, y) => x - y) as [number, number];
  if (a === b) return { complete: false, wants: [a], call: 'pon' };
  if (!suited(a) || suitBase(a) !== suitBase(b)) return { complete: false, wants: [] };
  const wants: number[] = [];
  if (b === a + 1) {
    if (rank(a) > 1) wants.push(a - 1);
    if (rank(b) < 9) wants.push(b + 1);
  } else if (b === a + 2) {
    wants.push(a + 1);
  }
  return wants.length ? { complete: false, wants, call: 'chi' } : { complete: false, wants: [] };
}

// ---------------------------------------------------------------- premove vs draw

export type Impact = 'pair' | 'triplet' | 'run';

/**
 * Does a fresh draw change the case for a queued premove? It does when the
 * premove tile and the drawn tile make a set: a pair (same kind), a triplet
 * (same kind + a copy already in hand), or could sit in one run together (same
 * suit, 1 or 2 apart — whether or not the third tile is held).
 * `rest` = the other hand tiles' kinds (not the premove tile, not the draw).
 */
export function drawImpact(premove: number, drawn: number, rest: number[]): Impact | undefined {
  if (premove === drawn) return rest.includes(premove) ? 'triplet' : 'pair';
  if (!suited(premove) || !suited(drawn) || suitBase(premove) !== suitBase(drawn)) return undefined;
  const gap = Math.abs(premove - drawn);
  return gap === 1 || gap === 2 ? 'run' : undefined;
}

// ---------------------------------------------------------------- fu

const yaochuu = (k: number) => k >= 27 || rank(k) === 1 || rank(k) === 9;

export interface Worth {
  /** what the group is, e.g. "triplet" */
  label: string;
  /** fu it scores as it stands (concealed), or the fu a value pair adds */
  fu: number;
  /** a triplet of dragons / seat wind / round wind is itself a yaku */
  yakuhai: boolean;
}

/**
 * What a group is worth toward the hand's fu (Tenhou rules), read as concealed:
 * triplet 4 (simples) / 8 (terminals, honors); a quad if declared as a closed
 * kan 16 / 32; runs 0. A pair of dragons / seat wind / round wind adds 2 each
 * (a double-wind pair 4).
 */
export function worthOf(kinds: number[], seatWind: number, roundWind: number): Worth | undefined {
  const k = kinds[0];
  if (k === undefined) return undefined;
  const value = (k >= 31 ? 1 : 0) + (k === seatWind ? 1 : 0) + (k === roundWind ? 1 : 0);
  const same = kinds.every((x) => x === k);
  if (same && kinds.length === 4) return { label: 'quad · as kan', fu: yaochuu(k) ? 32 : 16, yakuhai: value > 0 };
  if (same && kinds.length === 3) return { label: 'triplet', fu: yaochuu(k) ? 8 : 4, yakuhai: value > 0 };
  if (isSet(kinds)) return { label: 'run', fu: 0, yakuhai: false };
  if (same && kinds.length === 2 && value > 0) return { label: 'value pair', fu: 2 * value, yakuhai: false };
  return undefined;
}

// ---------------------------------------------------------------- rows

/**
 * Pack the hand into rows of `cap` without splitting a group across rows. Units
 * (a group, or a loose tile) are laid in order; one that doesn't fit what's left
 * of a row waits for the next row, while the loose tiles after it fill the gap.
 * `last` (the loose drawn tile) always goes at the very end.
 */
/**
 * Lay the hand out in rows of `cap`, keeping each group on one row when it can,
 * and never using more than 2 rows for a hand that fits in 2.
 */
export function packRows<T extends { id: number }>(tiles: T[], gs: Group[], cap: number, last?: T): T[][] {
  const groupOf = new Map<number, number>();
  for (const g of gs) for (const id of g.tiles) groupOf.set(id, g.id);
  const units: T[][] = [];
  for (const t of tiles) {
    const g = groupOf.get(t.id);
    const prev = units[units.length - 1];
    if (g !== undefined && prev && groupOf.get(prev[0]!.id) === g) prev.push(t);
    else units.push([t]);
  }
  const rows: T[][] = [];
  let row: T[] = [];
  let carry: T[][] = [];
  const put = (u: T[]) => {
    if (row.length + u.length <= cap || row.length === 0) row.push(...u);
    else carry.push(u);
  };
  const flush = () => {
    rows.push(row);
    row = [];
    const c = carry;
    carry = [];
    c.forEach(put);
  };
  for (const u of units) {
    put(u);
    if (row.length >= cap) flush();
  }
  while (carry.length) flush();
  if (row.length) rows.push(row);
  if (last) {
    // the drawn tile goes at the end of the last row with room for it (an
    // earlier row may have a gap a group couldn't fill)
    const open = [...rows].reverse().find((r) => r.length < cap);
    if (open) open.push(last);
    else rows.push([last]);
  }
  // The tray has room for exactly 2 rows (its height never changes). If the
  // groups can't be packed into 2 rows without splitting one, let groups wrap:
  // plain rows of `cap`, in the same order.
  const total = tiles.length + (last ? 1 : 0);
  if (rows.length > 2 && total <= cap * 2) {
    const flat = [...tiles, ...(last ? [last] : [])];
    return [flat.slice(0, cap), flat.slice(cap)].filter((r) => r.length);
  }
  return rows;
}

// ---------------------------------------------------------------- spotting

/** the tile kind the player tapped: every visible copy lights up on the mat */
export const spotKind = writable<number | null>(null);

// ---------------------------------------------------------------- odds

export interface Live {
  kind: number;
  /** copies not visible to you anywhere (could still be drawn or discarded) */
  left: number;
  /** copies in your own concealed hand */
  mine: number;
  /** copies sitting in discard ponds (incl. ones that were called) */
  discarded: number;
  /** copies otherwise visible: open melds, dora indicators */
  other: number;
  /** chance (0..1) to draw at least one before the wall runs out */
  drawOdds: number;
}

/** how many visible copies of each kind, split by where they are */
function visibility(view: PlayerView) {
  const mine = new Array(34).fill(0);
  const discarded = new Array(34).fill(0);
  const other = new Array(34).fill(0);
  for (const s of view.seats) {
    if (s.seat === view.you) for (const t of s.hand ?? []) mine[t.kind]++;
    for (const d of s.discards) {
      // a called discard also shows up in the caller's meld; count it once, here
      discarded[d.kind]++;
    }
    for (const m of s.melds) {
      const tiles = [...m.tiles];
      // the called tile is already counted in a pond
      if (m.takenKind !== undefined && m.from !== undefined) {
        const i = tiles.indexOf(m.takenKind);
        if (i >= 0) tiles.splice(i, 1);
      }
      for (const k of tiles) other[k]++;
    }
  }
  for (const k of view.doraIndicators) other[k]++;
  return { mine, discarded, other };
}

/** Number of draws the viewer still gets from the live wall (in turn order). */
export function drawsLeft(view: PlayerView): number {
  const next = (view.turn + 1) % 4; // after the current turn/discard, the next seat draws
  const offset = (view.you - next + 4) % 4;
  if (offset >= view.wallRemaining) return 0;
  return Math.floor((view.wallRemaining - 1 - offset) / 4) + 1;
}

/** P(at least one of `good` copies among `n` draws from `pool` unknown tiles). */
export function hitChance(pool: number, good: number, n: number): number {
  if (good <= 0 || n <= 0 || pool <= 0) return 0;
  if (n >= pool) return 1;
  let miss = 1;
  for (let i = 0; i < n; i++) {
    const rest = pool - i;
    if (rest - good <= 0) return 1;
    miss *= (rest - good) / rest;
  }
  return 1 - miss;
}

/** Combined read for a group's wants: total live copies and the chance to draw any of them. */
export function liveAny(view: PlayerView, kinds: number[]): { left: number; odds: number } {
  const per = liveInfo(view, kinds);
  const left = per.reduce((n, l) => n + l.left, 0);
  const vis = visibility(view);
  let seen = 0;
  for (let k = 0; k < 34; k++) seen += vis.mine[k] + vis.discarded[k] + vis.other[k];
  return { left, odds: hitChance(136 - seen, left, drawsLeft(view)) };
}

export function liveInfo(view: PlayerView, kinds: number[]): Live[] {
  const vis = visibility(view);
  let seen = 0;
  for (let k = 0; k < 34; k++) seen += vis.mine[k] + vis.discarded[k] + vis.other[k];
  const pool = 136 - seen; // tiles you can't see: wall + other hands + dead wall
  const n = drawsLeft(view);
  return kinds.map((kind) => {
    const left = Math.max(0, 4 - vis.mine[kind] - vis.discarded[kind] - vis.other[kind]);
    return {
      kind,
      left,
      mine: vis.mine[kind],
      discarded: vis.discarded[kind],
      other: vis.other[kind],
      drawOdds: hitChance(pool, left, n),
    };
  });
}

// ---------------------------------------------------------------- arrangement

/**
 * Lay out the hand so each group's tiles sit together, at the slot where the
 * group's first tile would otherwise be. Group members are ordered by kind.
 */
export function arrange(tiles: TileView[], gs: Group[]): TileView[] {
  const groupOf = new Map<number, Group>();
  for (const g of gs) for (const id of g.tiles) groupOf.set(id, g);
  const byId = new Map(tiles.map((t) => [t.id, t]));
  const out: TileView[] = [];
  const emitted = new Set<number>();
  for (const t of tiles) {
    const g = groupOf.get(t.id);
    if (!g) {
      out.push(t);
      continue;
    }
    if (emitted.has(g.id)) continue;
    emitted.add(g.id);
    const members = g.tiles
      .map((id) => byId.get(id))
      .filter((x): x is TileView => !!x)
      .sort((a, b) => a.kind - b.kind || Number(a.red) - Number(b.red));
    out.push(...members);
  }
  return out;
}

// ---------------------------------------------------------------- mutations

export function groupOfTile(id: number): Group | undefined {
  return get(groups).find((g) => g.tiles.includes(id));
}

/** a group of yours holds this tile: it is kept (the coach's groups don't keep) */
export function keeps(id: number): boolean {
  return get(groups).some((g) => !g.coach && g.tiles.includes(id));
}

/**
 * The coach's reading of the hand, as groups: `parts` are kinds, matched to
 * the `free` tile ids (the tiles not in a group of yours). The coach's old
 * groups go; yours stay.
 */
export function setCoachGroups(parts: number[][], free: TileView[]): void {
  const mine = get(groups).filter((g) => !g.coach);
  const left = [...free];
  const used = new Set(mine.map((g) => g.color));
  const made: Group[] = [];
  for (const part of parts) {
    const ids: number[] = [];
    for (const k of part) {
      const i = left.findIndex((t) => t.kind === k);
      if (i < 0) break;
      ids.push(left[i]!.id);
      left.splice(i, 1);
    }
    if (ids.length !== part.length || ids.length < 2) continue;
    const color = GROUP_COLORS.find((c) => !used.has(c)) ?? GROUP_COLORS[nextId % GROUP_COLORS.length]!;
    used.add(color);
    made.push({ id: nextId++, color, tiles: ids, armed: false, coach: true });
  }
  const a = get(activeGroup);
  if (a != null && !mine.some((g) => g.id === a)) activeGroup.set(null);
  groups.set([...mine, ...made]);
}

export function clearCoachGroups(): void {
  if (get(groups).some((g) => g.coach)) setCoachGroups([], []);
}

/**
 * Tap on a hand tile. With no group open, open the tile's group (or start a new
 * one around it). With a group open, toggle the tile in/out of it.
 */
export function tapTile(id: number): void {
  const active = get(activeGroup);
  const gs = get(groups);
  if (active == null || !gs.some((g) => g.id === active)) {
    const own = gs.find((g) => g.tiles.includes(id));
    if (own) {
      activeGroup.set(own.id);
      return;
    }
    const used = new Set(gs.map((g) => g.color));
    const color = GROUP_COLORS.find((c) => !used.has(c)) ?? GROUP_COLORS[nextId % GROUP_COLORS.length]!;
    const g: Group = { id: nextId++, color, tiles: [id], armed: false };
    groups.set([...gs, g]);
    activeGroup.set(g.id);
    return;
  }
  const next = gs
    .map((g) => {
      if (g.id === active) {
        const has = g.tiles.includes(id);
        return { ...g, tiles: has ? g.tiles.filter((x) => x !== id) : [...g.tiles, id], armed: false, coach: false };
      }
      // a tile lives in one group at most: pull it out of any other
      return g.tiles.includes(id) ? { ...g, tiles: g.tiles.filter((x) => x !== id), armed: false, coach: false } : g;
    })
    .filter((g) => g.tiles.length > 0);
  groups.set(next);
  if (!next.some((g) => g.id === active)) activeGroup.set(null);
}

/** Long-press on a hand tile: edit its group, or start a new group around it. */
export function holdTile(id: number): void {
  const own = get(groups).find((g) => g.tiles.includes(id));
  if (own && get(activeGroup) === own.id) return; // already editing it
  closeGroup();
  tapTile(id); // with nothing open, this opens the tile's group or starts one
}

/** Finish editing. Single-tile groups dissolve: a group is about relationships. */
export function closeGroup(): void {
  activeGroup.set(null);
  groups.update((gs) => gs.filter((g) => g.tiles.length > 1));
}

export function toggleArmed(groupId: number): void {
  groups.update((gs) => gs.map((g) => (g.id === groupId ? { ...g, armed: !g.armed } : g)));
}

export function dissolve(groupId: number): void {
  groups.update((gs) => gs.filter((g) => g.id !== groupId));
  if (get(activeGroup) === groupId) activeGroup.set(null);
}

/**
 * Keep groups in sync with the hand: drop tiles that left it (discarded,
 * called into a meld, new hand), dissolve emptied groups, and pull a freshly
 * drawn tile into the group it completes.
 */
let lastDrawn: number | undefined;
/** which hand the groups belong to: tile ids are dealt afresh each hand */
let lastHand = '';
export function syncGroups(view: PlayerView): void {
  const self = view.seats.find((s) => s.seat === view.you);
  const hand = self?.hand ?? [];
  const ids = new Set(hand.map((t) => t.id));
  const handKey = `${view.roundWind}|${view.kyoku}|${view.honba}`;
  if (handKey !== lastHand) {
    if (lastHand && get(groups).length) groups.set([]);
    lastHand = handKey;
  }
  let gs = get(groups)
    .map((g) => {
      const tiles = g.tiles.filter((id) => ids.has(id));
      // a call consumed part of the group: it no longer means what it did
      return tiles.length === g.tiles.length ? g : { ...g, tiles, armed: false };
    })
    .filter((g) => g.tiles.length > 0 && (g.tiles.length > 1 || g.id === get(activeGroup)));

  const drawnId = self?.drawnId;
  if (drawnId != null && drawnId !== lastDrawn && !gs.some((g) => g.tiles.includes(drawnId))) {
    const drawn = hand.find((t) => t.id === drawnId);
    const kindOf = new Map(hand.map((t) => [t.id, t.kind]));
    const home = drawn && gs.find((g) => intentOf(g.tiles.map((id) => kindOf.get(id)!)).wants.includes(drawn.kind));
    if (home) {
      gs = gs.map((g) => (g === home ? { ...g, tiles: [...g.tiles, drawnId], armed: false } : g));
      justJoined.set(drawnId);
    }
  }
  lastDrawn = drawnId;
  if (view.phase !== 'playing') gs = [];
  groups.set(gs);
  const a = get(activeGroup);
  if (a != null && !gs.some((g) => g.id === a)) activeGroup.set(null);
}

/** a drawn tile that just slid into its group (for a brief highlight) */
export const justJoined = writable<number | null>(null);

/**
 * The armed call to make on this claim window, if any group asked for it:
 * pon for an armed pair of the claimed kind, chi using exactly an armed partial run.
 */
export function armedClaim(view: PlayerView) {
  if (view.sub !== 'claim' || !view.claim) return undefined;
  const self = view.seats.find((s) => s.seat === view.you);
  const kindOf = new Map((self?.hand ?? []).map((t) => [t.id, t.kind]));
  const redIds = new Set((self?.hand ?? []).filter((t) => t.red).map((t) => t.id));
  const ck = view.claim.tile.kind;
  for (const g of get(groups)) {
    if (!g.armed) continue;
    const kinds = g.tiles.map((id) => kindOf.get(id)!).sort((a, b) => a - b);
    const it = intentOf(kinds);
    if (!it.wants.includes(ck)) continue;
    // the group holds a red five: call with it (when that's a choice), so the
    // meld uses exactly the grouped tiles
    const wantsRed = g.tiles.some((id) => redIds.has(id));
    const pickRed = (opts: Action[]) => opts.find((x) => !!(x as { red?: boolean }).red === wantsRed) ?? opts[0];
    if (it.call === 'pon') {
      const a = pickRed(view.legal.filter((x) => x.type === 'pon'));
      if (a) return a;
    } else if (it.call === 'chi') {
      const a = pickRed(view.legal.filter(
        (x) => x.type === 'chi' && [...(x as any).tiles].sort((p: number, q: number) => p - q).join() === kinds.join(),
      ));
      if (a) return a;
    }
  }
  return undefined;
}
