import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGames } from './mjai.js';
import { replayGame } from './replay.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = join(here, '..', 'fixtures', 'sample.mjai.jsonl');

describe('mjai replay + scorer agreement', () => {
  const games = parseGames(readFileSync(fixture, 'utf8'));
  const checks = games.flatMap(replayGame);

  it('finds every hora in the fixtures', () => {
    expect(checks.length).toBe(2);
    expect(checks.every((c) => c.engine.agari)).toBe(true);
  });

  it('agrees on fu and han with the logged results', () => {
    for (const c of checks) {
      expect(c.fuHanChecked).toBe(true);
      expect(c.fuHanMatch, `${c.kyoku}: ${c.notes.join('; ')}`).toBe(true);
    }
  });

  it('agrees on the point transfer (winner delta)', () => {
    for (const c of checks) {
      expect(c.pointsChecked).toBe(true);
      expect(c.pointsMatch, `${c.kyoku}: ${c.notes.join('; ')}`).toBe(true);
    }
  });

  it('reconstructs the right win types', () => {
    expect(checks[0]!.winType).toBe('ron');
    expect(checks[1]!.winType).toBe('tsumo');
  });
});
