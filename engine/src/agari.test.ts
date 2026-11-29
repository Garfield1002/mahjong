import { describe, it, expect } from 'vitest';
import { parseHand, decomposeStandard, isChiitoitsu, isKokushi } from './index.js';

describe('agari decomposition', () => {
  it('decomposes a simple hand into 4 sets + pair', () => {
    const d = decomposeStandard(parseHand('123m 456m 789m 123p 11s').counts);
    expect(d.length).toBeGreaterThanOrEqual(1);
    for (const parse of d) {
      expect(parse.length).toBe(5);
      expect(parse.filter((p) => p.type === 'pair').length).toBe(1);
    }
  });

  it('finds multiple decompositions when they exist', () => {
    // 111222333m can be three triplets OR three identical runs 123m x3
    const d = decomposeStandard(parseHand('111222333m 456p 99s').counts);
    const kinds = new Set(d.map((p) => p.map((x) => `${x.type}${x.tile}`).sort().join(',')));
    expect(kinds.size).toBeGreaterThanOrEqual(2);
  });

  it('respects requiredSets for open hands', () => {
    // 3 concealed sets + pair (one meld already called)
    const d = decomposeStandard(parseHand('123m 456m 789m 11p').counts, 3);
    expect(d.length).toBe(1);
    expect(d[0]!.length).toBe(4);
  });

  it('recognises chiitoitsu and kokushi shapes', () => {
    expect(isChiitoitsu(parseHand('11m 22m 33p 44p 55s 66s 77s').counts)).toBe(true);
    expect(isChiitoitsu(parseHand('111m 22m 33p 44p 55s 66s 7s7s').counts)).toBe(false);
    expect(isKokushi(parseHand('119m 19p 19s 1234567z').counts)).toBe(true);
    expect(isKokushi(parseHand('123m 19p 19s 1234567z').counts)).toBe(false);
  });
});
