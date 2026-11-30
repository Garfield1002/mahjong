import { describe, it, expect } from 'vitest';
import {
  parseHand,
  shanten,
  shantenStandard,
  shantenChiitoitsu,
  shantenKokushi,
  isAgari,
} from './index.js';

const sh = (s: string) => shanten(parseHand(s).counts);

describe('shanten', () => {
  it('detects complete standard hands (-1)', () => {
    expect(sh('123m 456m 789m 123p 11s')).toBe(-1);
    expect(sh('111m 222m 333m 444m 55m')).toBe(-1); // four triplets + pair
  });

  it('detects tenpai (0)', () => {
    expect(sh('123m 456m 789m 123p 1s')).toBe(0); // tanki wait
    expect(sh('123m 456m 789m 12p 11s')).toBe(0); // ryanmen/penchan wait
  });

  it('grades iishanten and beyond', () => {
    expect(sh('123m 456m 789m 13p 1s 9s')).toBe(1);
    expect(shantenStandard(parseHand('19m 19p 19s 1234567z').counts)).toBeGreaterThan(0);
  });

  it('handles chiitoitsu', () => {
    expect(shantenChiitoitsu(parseHand('11m 22m 33p 44p 55s 66s 7s').counts)).toBe(0);
    expect(shantenChiitoitsu(parseHand('11m 22m 33p 44p 55s 66s 77s').counts)).toBe(-1);
  });

  it('handles kokushi', () => {
    expect(shantenKokushi(parseHand('19m 19p 19s 1234567z').counts)).toBe(0); // 13 singles, tenpai
    expect(shantenKokushi(parseHand('119m 19p 19s 1234567z').counts)).toBe(-1); // with a pair
  });

  it('overall shanten picks the best of the three', () => {
    // chiitoitsu tenpai even though standard would be worse
    expect(sh('11m 22m 33p 44p 55s 66s 7s')).toBe(0);
    expect(isAgari(parseHand('11m 22m 33p 44p 55s 66s 77s').counts)).toBe(true);
  });

  it('respects called melds (fewer concealed sets needed)', () => {
    // 1 meld already => need 3 sets + pair from 10 concealed tiles
    expect(shantenStandard(parseHand('123m 456m 789m 1p').counts, 1)).toBe(0);
  });
});

describe('fast shantenStandard', () => {
  it('agrees with the reference DFS on 40k random hands (all meld counts)', async () => {
    const { shantenStandard, shantenStandardReference } = await import('./shanten.js');
    // seeded xorshift so a failure is reproducible
    let x = 0x9e3779b9;
    const rnd = (n: number) => {
      x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
      return x % n;
    };
    for (let n = 0; n < 40_000; n++) {
      const melds = rnd(5);
      const size = 14 - 3 * melds - rnd(2); // 13- or 14-tile equivalents
      const c = new Array(34).fill(0);
      // bias some hands into one suit (chinitsu-like hands stress the DFS)
      const oneSuit = rnd(4) === 0 ? rnd(3) * 9 : -1;
      for (let t = 0; t < size; ) {
        const k = oneSuit >= 0 ? oneSuit + rnd(9) : rnd(34);
        if (c[k] < 4) { c[k]++; t++; }
      }
      const a = shantenStandard(c, melds);
      const b = shantenStandardReference(c, melds);
      if (a !== b) throw new Error(`mismatch on ${JSON.stringify(c)} melds=${melds}: fast ${a} ref ${b}`);
    }
  });
});

describe('isTenpai (karaten)', () => {
  it('a wait only on the 5th copy of a kind you hold all 4 of is noten', async () => {
    const { isTenpai } = await import('./shanten.js');
    expect(isTenpai(parseHand('1111m234p567p789s').counts, 0)).toBe(false);
    expect(isTenpai(parseHand('1112m234p567p789s').counts, 0)).toBe(true);
  });
});
