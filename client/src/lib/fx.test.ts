import { describe, expect, it } from 'vitest';
import { YAKUMAN_KANJI, tierOf } from './fx';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

describe('the size of a win’s moment', () => {
  it('tiers by limit', () => {
    expect(tierOf('', 0)).toBe(0);
    expect(tierOf('Mangan', 0)).toBe(1);
    expect(tierOf('Haneman', 0)).toBe(1);
    expect(tierOf('Baiman', 0)).toBe(2);
    expect(tierOf('Sanbaiman', 0)).toBe(2);
    expect(tierOf('Kazoe yakuman', 0)).toBe(3);
    expect(tierOf('Yakuman', 1)).toBe(3);
    expect(tierOf('Double yakuman', 2)).toBe(3);
  });
  it('every yakuman the scorer names has its kanji', () => {
    const src = readFileSync(fileURLToPath(new URL('../../../engine/src/score.ts', import.meta.url)), 'utf8');
    const names = new Set<string>();
    for (const m of src.matchAll(/name: '([^']+)'[^}\n]*yakuman: true/g)) names.add(m[1]!);
    for (const m of src.matchAll(/name: \w+ \? '([^']+)' : '([^']+)'[^}\n]*yakuman: true/g)) names.add(m[1]!), names.add(m[2]!);
    expect(names.size).toBeGreaterThan(10);
    for (const n of names) expect(YAKUMAN_KANJI[n], n).toBeTruthy();
  });
});
