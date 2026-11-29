/**
 * Winning-hand decomposition: enumerate every way the concealed tiles form
 * 4 sets + 1 pair (standard), plus the chiitoitsu and kokushi special shapes.
 *
 * The scorer walks these decompositions and keeps the highest-scoring one.
 */

import { isSuited } from './tiles.js';
import type { DecompPart } from './types.js';

/**
 * All full standard decompositions of a 34-count array into `requiredSets`
 * sets + one pair. `requiredSets` < 4 when the hand has called melds.
 */
export function decomposeStandard(counts: number[], requiredSets = 4): DecompPart[][] {
  const results: DecompPart[][] = [];
  const c = counts.slice();

  // Enumerate all ways to break `c` entirely into sets (no remainder).
  const setDecomps = (start: number): DecompPart[][] => {
    let i = start;
    while (i < 34 && c[i] === 0) i++;
    if (i === 34) return [[]];

    const out: DecompPart[][] = [];
    // triplet
    if (c[i]! >= 3) {
      c[i]! -= 3;
      for (const rest of setDecomps(i)) {
        out.push([{ type: 'kotsu', tile: i, open: false }, ...rest]);
      }
      c[i]! += 3;
    }
    // sequence
    if (isSuited(i) && i % 9 <= 6 && c[i + 1]! > 0 && c[i + 2]! > 0) {
      c[i]!--; c[i + 1]!--; c[i + 2]!--;
      for (const rest of setDecomps(i)) {
        out.push([{ type: 'shuntsu', tile: i, open: false }, ...rest]);
      }
      c[i]!++; c[i + 1]!++; c[i + 2]!++;
    }
    return out;
  };

  for (let pair = 0; pair < 34; pair++) {
    if (c[pair]! < 2) continue;
    c[pair]! -= 2;
    for (const sets of setDecomps(0)) {
      if (sets.length === requiredSets) {
        results.push([{ type: 'pair', tile: pair, open: false }, ...sets]);
      }
    }
    c[pair]! += 2;
  }

  return results;
}

export function isChiitoitsu(counts: number[]): boolean {
  let pairs = 0;
  let total = 0;
  for (const v of counts) {
    total += v;
    if (v === 2) pairs++;
    else if (v !== 0) return false; // chiitoi needs exactly pairs, no triplet/quad
  }
  return pairs === 7 && total === 14;
}

export function isKokushi(counts: number[]): boolean {
  const yao = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
  let total = 0;
  let pair = 0;
  for (let k = 0; k < 34; k++) {
    const v = counts[k]!;
    total += v;
    if (v === 0) continue;
    if (!yao.includes(k)) return false;
    if (v === 2) pair++;
    else if (v !== 1) return false;
  }
  return total === 14 && pair === 1 && yao.every((k) => counts[k]! >= 1);
}

/** Chiitoitsu decomposition as 7 "pair" parts (for fu/yaku uniformity). */
export function chiitoitsuParts(counts: number[]): DecompPart[] {
  const parts: DecompPart[] = [];
  for (let k = 0; k < 34; k++) {
    if (counts[k] === 2) parts.push({ type: 'pair', tile: k, open: false });
  }
  return parts;
}
