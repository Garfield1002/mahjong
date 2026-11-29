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

/** Standard (4 sets + 1 pair) shanten via DFS over the count array. */
export function shantenStandard(counts: number[], melds = 0): number {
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

/** True when the given concealed counts (+ melds) form a complete winning hand. */
export function isAgari(counts: number[], melds = 0): boolean {
  return shanten(counts, melds) === -1;
}
