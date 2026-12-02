import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { YAKU_EN } from './tiles';

/** every yaku name the scorer can put on a win card, read from its source */
function scorerNames(): string[] {
  const src = readFileSync(fileURLToPath(new URL('../../../engine/src/score.ts', import.meta.url)), 'utf8');
  const names = new Set<string>();
  for (const m of src.matchAll(/(?:name: |add\()'([A-Z][^']+)'/g)) names.add(m[1]!);
  for (const m of src.matchAll(/\? '([A-Z][^']+)' : '([A-Z][^']+)'/g)) names.add(m[1]!), names.add(m[2]!);
  for (const k of ['haku', 'hatsu', 'chun']) names.add(`Yakuhai (${k})`);
  return [...names];
}

describe('yaku glosses', () => {
  it('every yaku the scorer names has an English gloss', () => {
    const names = scorerNames();
    expect(names.length).toBeGreaterThan(40);
    expect(names.filter((n) => !YAKU_EN[n])).toEqual([]);
  });
});

import { parseHand, shanten } from '@mahjong/engine';
import { YAKU_CARDS } from './course/yakuCards';

describe('yaku cards', () => {
  it('every example hand is a complete 14-tile hand', () => {
    for (const [name, c] of Object.entries(YAKU_CARDS)) {
      if (!c.hand) continue;
      const p = parseHand(c.hand);
      expect([name, p.tiles.length]).toEqual([name, 14]);
      expect([name, shanten(p.counts, 0)]).toEqual([name, -1]);
    }
  });
  it('every card is for a yaku the win card can show', () => {
    expect(Object.keys(YAKU_CARDS).filter((n) => !YAKU_EN[n])).toEqual([]);
  });
});

describe('yaku card highlights', () => {
  it('each key points at a set the example hand has', () => {
    for (const [name, c] of Object.entries(YAKU_CARDS)) {
      if (!c.key) continue;
      const n = (c.hand ?? '').split(' ').filter(Boolean).length;
      for (const i of c.key) expect(i, name).toBeLessThan(n);
    }
  });
});
