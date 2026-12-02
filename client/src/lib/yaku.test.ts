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
