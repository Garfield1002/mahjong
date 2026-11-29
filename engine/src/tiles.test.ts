import { describe, it, expect } from 'vitest';
import {
  parseHand,
  kindOf,
  suitOf,
  rankOf,
  isYaochuu,
  isSimple,
  isTerminal,
  doraFromIndicator,
  parseMjaiTile,
  totalCount,
} from './index.js';

describe('tiles', () => {
  it('parses a compact hand string', () => {
    const h = parseHand('123m 456p 789s 11z');
    expect(totalCount(h.counts)).toBe(11);
    expect(h.counts[kindOf('m', 1)]).toBe(1);
    expect(h.counts[kindOf('p', 4)]).toBe(1);
    expect(h.counts[kindOf('s', 9)]).toBe(1);
    expect(h.counts[kindOf('z', 1)]).toBe(2); // two East
  });

  it('counts red fives via 0', () => {
    const h = parseHand('0m5m5m');
    expect(h.aka).toBe(1);
    expect(h.counts[kindOf('m', 5)]).toBe(3);
  });

  it('classifies tiles', () => {
    expect(isTerminal(kindOf('m', 1))).toBe(true);
    expect(isTerminal(kindOf('m', 5))).toBe(false);
    expect(isSimple(kindOf('p', 5))).toBe(true);
    expect(isYaochuu(kindOf('z', 1))).toBe(true);
    expect(isYaochuu(kindOf('s', 9))).toBe(true);
    expect(suitOf(kindOf('s', 3))).toBe('s');
    expect(rankOf(kindOf('z', 5))).toBe(5);
  });

  it('computes dora from indicator with wraparound', () => {
    expect(doraFromIndicator(kindOf('m', 1))).toBe(kindOf('m', 2));
    expect(doraFromIndicator(kindOf('m', 9))).toBe(kindOf('m', 1));
    expect(doraFromIndicator(kindOf('z', 4))).toBe(kindOf('z', 1)); // North -> East
    expect(doraFromIndicator(33)).toBe(31); // Chun -> Haku
  });

  it('parses mjai tiles including red and named honors', () => {
    expect(parseMjaiTile('5m')).toEqual({ kind: kindOf('m', 5), red: false });
    expect(parseMjaiTile('0p')).toEqual({ kind: kindOf('p', 5), red: true });
    expect(parseMjaiTile('E')).toEqual({ kind: 27, red: false });
    expect(parseMjaiTile('7z')).toEqual({ kind: 33, red: false });
  });
});
