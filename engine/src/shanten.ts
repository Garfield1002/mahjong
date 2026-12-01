/**
 * Shanten (distance from tenpai) for a concealed hand given a length-34 count array.
 *
 * Conventions:
 *   shanten = -1  -> the hand is a complete winning shape (agari)
 *   shanten =  0  -> tenpai (one tile away)
 *   shanten >  0  -> that many tile-swaps from tenpai
 *
 * `melds` = number of already-called (open) melds; those occupy set-slots so the
 * concealed counts should contain only the remaining concealed tiles.
 * Chiitoitsu and kokushi are only valid for a fully concealed 13/14-tile hand
 * (melds === 0).
 */

import { YAOCHUU_KINDS } from './tiles.js';

/**
 * Standard (4 sets + 1 pair) shanten via one DFS over the whole count array.
 * Kept as the reference implementation: `shantenStandard` below must agree
 * with it on every hand (checked by a randomized test).
 */
export function shantenStandardReference(counts: number[], melds = 0): number {
  const c = counts.slice();
  let best = 8;

  // melds: completed sets already; partials: taatsu/pairs used toward sets (<=4 slots total)
  const dfs = (i: number, m: number, partials: number, hasPair: boolean): void => {
    if (m + partials > 4) return;
    while (i < 34 && c[i] === 0) i++;
    if (i === 34) {
      const sh = 8 - 2 * m - partials - (hasPair ? 1 : 0);
      if (sh < best) best = sh;
      return;
    }

    const suited = i < 27;
    const rank = suited ? i % 9 : -1; // 0-based within suit

    // complete triplet
    if (c[i]! >= 3) {
      c[i]! -= 3;
      dfs(i, m + 1, partials, hasPair);
      c[i]! += 3;
    }
    // complete sequence
    if (suited && rank <= 6 && c[i + 1]! > 0 && c[i + 2]! > 0) {
      c[i]!--; c[i + 1]!--; c[i + 2]!--;
      dfs(i, m + 1, partials, hasPair);
      c[i]!++; c[i + 1]!++; c[i + 2]!++;
    }
    // the pair (only one allowed)
    if (!hasPair && c[i]! >= 2) {
      c[i]! -= 2;
      dfs(i, m, partials, true);
      c[i]! += 2;
    }
    // partial: pair-as-taatsu (toward a triplet)
    if (c[i]! >= 2) {
      c[i]! -= 2;
      dfs(i, m, partials + 1, hasPair);
      c[i]! += 2;
    }
    // partial: adjacent (ryanmen/penchan)
    if (suited && rank <= 7 && c[i + 1]! > 0) {
      c[i]!--; c[i + 1]!--;
      dfs(i, m, partials + 1, hasPair);
      c[i]!++; c[i + 1]!++;
    }
    // partial: gap (kanchan)
    if (suited && rank <= 6 && c[i + 2]! > 0) {
      c[i]!--; c[i + 2]!--;
      dfs(i, m, partials + 1, hasPair);
      c[i]!++; c[i + 2]!++;
    }
    // leave one tile as a floater
    c[i]!--;
    dfs(i, m, partials, hasPair);
    c[i]!++;
  };

  dfs(0, melds, 0, false);
  return best;
}

// ---- fast standard shanten ----
// The hand splits into independent blocks — each suit, and the honors (no
// runs). For a block we enumerate every reachable (sets, partials, pair)
// combination once and cache it by the block's counts; a hand then just
// combines four small lists. ~20-50x faster than the whole-hand DFS, which
// matters because bots evaluate thousands of hands per decision.

/** one reachable decomposition of a block, packed: sets | partials<<3 | pair<<6 */
const pack = (m: number, p: number, pair: number) => m | (p << 3) | (pair << 6);
const suitCache = new Map<number, number[]>();
const honorCache = new Map<number, number[]>();

function blockOptions(c: number[], runs: boolean): number[] {
  // memoized on (position, remaining counts): the same sub-problem recurs a
  // lot in one-suit hands, which made a plain DFS slow on them
  const n = c.length;
  const memo = new Map<number, number[]>();
  const key = (i: number): number => {
    let k = 0;
    for (let j = n - 1; j >= i; j--) k = k * 5 + c[j]!;
    return k * 10 + i;
  };
  // every (sets, partials, pair) the tiles from i onward can make (sets+partials <= 4)
  const rec = (i: number): number[] => {
    while (i < n && c[i] === 0) i++;
    if (i === n) return [pack(0, 0, 0)];
    const k = key(i);
    const hit = memo.get(k);
    if (hit) return hit;
    const out = new Set<number>();
    const add = (dm: number, dp: number, dpair: number, sub: number[]) => {
      for (const x of sub) {
        const m = (x & 7) + dm, p = ((x >> 3) & 7) + dp, pair = x >> 6;
        if (dpair && pair) continue;
        if (m + p > 4) continue;
        out.add(pack(m, p, pair | dpair));
      }
    };
    if (c[i]! >= 3) {
      c[i]! -= 3;
      add(1, 0, 0, rec(i));
      c[i]! += 3;
    }
    if (runs && i <= n - 3 && c[i + 1]! > 0 && c[i + 2]! > 0) {
      c[i]!--; c[i + 1]!--; c[i + 2]!--;
      add(1, 0, 0, rec(i));
      c[i]!++; c[i + 1]!++; c[i + 2]!++;
    }
    if (c[i]! >= 2) {
      c[i]! -= 2;
      const sub = rec(i);
      add(0, 0, 1, sub); // the pair
      add(0, 1, 0, sub); // or a partial toward a triplet
      c[i]! += 2;
    }
    if (runs && i <= n - 2 && c[i + 1]! > 0) {
      c[i]!--; c[i + 1]!--;
      add(0, 1, 0, rec(i));
      c[i]!++; c[i + 1]!++;
    }
    if (runs && i <= n - 3 && c[i + 2]! > 0) {
      c[i]!--; c[i + 2]!--;
      add(0, 1, 0, rec(i));
      c[i]!++; c[i + 2]!++;
    }
    c[i]!--;
    add(0, 0, 0, rec(i)); // a floater
    c[i]!++;
    const res = [...out];
    memo.set(k, res);
    return res;
  };
  return rec(0);
}

/** cached options for the block counts[from..from+len) */
function options(counts: number[], from: number, len: number, runs: boolean, cache: Map<number, number[]>): number[] {
  let key = 0;
  for (let i = from + len - 1; i >= from; i--) key = key * 5 + Math.min(4, counts[i]!);
  let o = cache.get(key);
  if (!o) {
    o = blockOptions(counts.slice(from, from + len).map((v) => Math.min(4, v)), runs);
    cache.set(key, o);
  }
  return o;
}

/** combine two option lists, keeping only what can still fit in `cap` slots */
function combine(a: number[], b: number[], cap: number): number[] {
  const out = new Set<number>();
  for (const x of a) {
    const xm = x & 7, xp = (x >> 3) & 7, xr = x >> 6;
    for (const y of b) {
      const ym = y & 7, yp = (y >> 3) & 7, yr = y >> 6;
      if (xr && yr) continue; // one pair only
      const m = xm + ym, p = xp + yp;
      if (m + p > cap) continue;
      out.add(pack(m, p, xr | yr));
    }
  }
  return [...out];
}

/** Standard (4 sets + 1 pair) shanten. */
export function shantenStandard(counts: number[], melds = 0): number {
  const cap = 4 - melds;
  let acc = options(counts, 0, 9, true, suitCache);
  acc = combine(acc, options(counts, 9, 9, true, suitCache), cap);
  acc = combine(acc, options(counts, 18, 9, true, suitCache), cap);
  acc = combine(acc, options(counts, 27, 7, false, honorCache), cap);
  let best = 8;
  for (const x of acc) {
    const m = x & 7, p = (x >> 3) & 7, pair = x >> 6;
    if (m + p > cap) continue;
    const sh = 8 - 2 * (m + melds) - p - pair;
    if (sh < best) best = sh;
  }
  return best;
}

/** Chiitoitsu (seven pairs) shanten; valid only for a concealed 13/14-tile hand. */
export function shantenChiitoitsu(counts: number[]): number {
  let pairs = 0;
  let kinds = 0;
  for (const v of counts) {
    if (v >= 1) kinds++;
    if (v >= 2) pairs++;
  }
  // need 7 distinct pairs; a kind can only contribute one pair
  return 6 - pairs + Math.max(0, 7 - kinds);
}

/** Kokushi musou (thirteen orphans) shanten; concealed only. */
export function shantenKokushi(counts: number[]): number {
  let kinds = 0;
  let hasPair = false;
  for (const k of YAOCHUU_KINDS) {
    const v = counts[k]!;
    if (v >= 1) kinds++;
    if (v >= 2) hasPair = true;
  }
  return 13 - kinds - (hasPair ? 1 : 0);
}

/** Overall shanten: min of standard, and (when fully concealed) chiitoitsu/kokushi. */
export function shanten(counts: number[], melds = 0): number {
  let best = shantenStandard(counts, melds);
  if (melds === 0) {
    best = Math.min(best, shantenChiitoitsu(counts), shantenKokushi(counts));
  }
  return best;
}

/**
 * Tenpai under Tenhou rules: some tile kind completes the hand AND that tile
 * can exist — a "wait" on the 5th copy of a kind you hold all 4 of (e.g.
 * 1111m waiting on 1m) is karaten, which counts as noten. (Shanten alone
 * would call that hand tenpai.)
 */
export function isTenpai(counts: number[], melds = 0, inMelds?: number[]): boolean {
  if (shanten(counts, melds) !== 0) return false;
  const c = counts.slice();
  for (let k = 0; k < 34; k++) {
    // a wait whose four tiles are all your own (in hand or in your melds) is no wait
    if (c[k]! + (inMelds?.[k] ?? 0) >= 4) continue;
    c[k]!++;
    const done = isAgari(c, melds);
    c[k]!--;
    if (done) return true;
  }
  return false;
}

/** True when the given concealed counts (+ melds) form a complete winning hand. */
export function isAgari(counts: number[], melds = 0): boolean {
  return shanten(counts, melds) === -1;
}
