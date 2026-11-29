import { describe, it, expect } from 'vitest';
import { scoreHand, doraFromIndicator } from './index.js';
import type { ScoreInput } from './types.js';

/**
 * Property / cross-validation tests: generate thousands of random winning hands
 * and check the scorer against an INDEPENDENT re-implementation of the Tenhou
 * points table + payment split, plus structural invariants. This substitutes for
 * an external corpus (no public mjai dataset is available) by catching any
 * divergence between two independent implementations of the scoring math.
 */

const rnd = (n: number) => Math.floor(Math.random() * n);

/** Build a random concealed 4-sets-+-pair winning shape; return counts + a wait. */
function randomWin(): { counts: number[]; winTile: number } | null {
  for (let attempt = 0; attempt < 60; attempt++) {
    const counts = new Array<number>(34).fill(0);
    const add = (tiles: number[]) => tiles.forEach((t) => counts[t]!++);
    for (let i = 0; i < 4; i++) {
      if (Math.random() < 0.5) {
        const low = rnd(3) * 9 + rnd(7); // shuntsu in a suit
        add([low, low + 1, low + 2]);
      } else {
        const k = rnd(34);
        add([k, k, k]); // kotsu
      }
    }
    const p = rnd(34);
    add([p, p]); // pair
    if (counts.some((c) => c > 4)) continue;
    const present: number[] = [];
    counts.forEach((c, k) => c > 0 && present.push(k));
    return { counts, winTile: present[rnd(present.length)]! };
  }
  return null;
}

const ceil100 = (n: number) => Math.ceil(n / 100) * 100;

/** Independent re-derivation of the total the winner receives (incl. honba+sticks). */
function expectedTotal(r: ReturnType<typeof scoreHand>, input: ScoreInput): number {
  let base: number;
  if (r.yakuman > 0) base = 8000 * r.yakuman;
  else if (r.han >= 13) base = 8000;
  else if (r.han >= 11) base = 6000;
  else if (r.han >= 8) base = 4000;
  else if (r.han >= 6) base = 3000;
  else if (r.han >= 5) base = 2000;
  else base = Math.min(r.fu * 2 ** (2 + r.han), 2000);

  const honba = input.honba ?? 0;
  const sticks = (input.riichiSticks ?? 0) * 1000;
  if (input.winType === 'ron') {
    return ceil100(base * (r.dealer ? 6 : 4)) + honba * 300 + sticks;
  }
  if (r.dealer) {
    return ceil100(base * 2) * 3 + honba * 300 + sticks;
  }
  return ceil100(base) * 2 + ceil100(base * 2) + honba * 300 + sticks;
}

function indicatorFor(kind: number): number {
  // the indicator whose "next tile" is `kind`
  for (let ind = 0; ind < 34; ind++) if (doraFromIndicator(ind) === kind) return ind;
  return 0;
}

describe('scorer cross-validation (random hands)', () => {
  it('matches an independent points/payment derivation for thousands of wins', () => {
    let scored = 0;
    for (let i = 0; i < 4000; i++) {
      const w = randomWin();
      if (!w) continue;
      const input: ScoreInput = {
        concealed: w.counts,
        melds: [],
        winTile: w.winTile,
        winType: Math.random() < 0.5 ? 'tsumo' : 'ron',
        roundWind: 27,
        seatWind: 27 + rnd(4),
        doraIndicators: Math.random() < 0.5 ? [rnd(34)] : [],
        uraIndicators: [],
        aka: 0,
        honba: rnd(3),
        riichiSticks: rnd(3),
        kuitan: true,
      };
      const r = scoreHand(input);
      if (!r.agari) continue;
      scored++;
      // winner's received points must equal the independent derivation
      expect(r.points, `han ${r.han} fu ${r.fu} ym ${r.yakuman} ${input.winType}`).toBe(
        expectedTotal(r, input),
      );
      // payment fields must sum to the same total
      const p = r.payments;
      const sum =
        (p.ron ?? 0) +
        (p.tsumoEach ?? 0) * (r.dealer ? 3 : 2) +
        (p.tsumoDealer ?? 0) +
        p.riichiSticks;
      expect(sum).toBe(r.points);
    }
    expect(scored).toBeGreaterThan(200); // sanity: we actually exercised the scorer
  });

  it('adds exactly one han per matching dora tile', () => {
    let checked = 0;
    for (let i = 0; i < 3000 && checked < 300; i++) {
      const w = randomWin();
      if (!w) continue;
      const baseInput: ScoreInput = {
        concealed: w.counts,
        melds: [],
        winTile: w.winTile,
        winType: 'ron',
        roundWind: 27,
        seatWind: 28,
        doraIndicators: [],
        uraIndicators: [],
        aka: 0,
        kuitan: true,
      };
      const r0 = scoreHand(baseInput);
      if (!r0.agari || r0.yakuman > 0) continue; // dora doesn't apply to yakuman
      // pick a present tile and point a dora indicator at it
      const present: number[] = [];
      w.counts.forEach((c, k) => c > 0 && present.push(k));
      const target = present[rnd(present.length)]!;
      const r1 = scoreHand({ ...baseInput, doraIndicators: [indicatorFor(target)] });
      if (r1.yakuman > 0) continue;
      expect(r1.han - r0.han).toBe(w.counts[target]);
      checked++;
    }
    expect(checked).toBeGreaterThan(50);
  });
});
