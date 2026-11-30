import { describe, it, expect } from 'vitest';
import { sha256, xoshiro128ss, uniformInt, seededUint32 } from './rng.js';
import { Wall } from './wall.js';

const hex = (w: Uint32Array) => [...w].map((x) => x.toString(16).padStart(8, '0')).join('');

describe('rng', () => {
  it('sha256 matches the FIPS test vectors', () => {
    expect(hex(sha256('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(hex(sha256(''))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
  it('xoshiro128** matches the reference output', () => {
    const next = xoshiro128ss(1, 2, 3, 4);
    expect([next(), next(), next(), next()]).toEqual([11520, 0, 5927040, 70819200]);
  });
  it('uniformInt stays in range', () => {
    const next = seededUint32('range');
    for (let n = 1; n < 200; n++) {
      const v = uniformInt(next, n);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(n);
    }
  });
  it('walls are reproducible from the seed, and differ between seeds', () => {
    const a = Wall.build('seed-a').deal().hands.flat().map((t) => t.id);
    const a2 = Wall.build('seed-a').deal().hands.flat().map((t) => t.id);
    const b = Wall.build('seed-b').deal().hands.flat().map((t) => t.id);
    expect(a).toEqual(a2);
    expect(a).not.toEqual(b);
  });
  it('the first tile of the wall is uniform over the 136 tiles (chi-square)', () => {
    const N = 13600;
    const counts = new Array(136).fill(0);
    for (let i = 0; i < N; i++) counts[Wall.build(`u${i}`).deal().hands[0]![0]!.id]++;
    const expected = N / 136;
    const chi = counts.reduce((s, c) => s + (c - expected) ** 2 / expected, 0);
    expect(chi).toBeLessThan(190); // 135 dof, p≈0.001 ≈ 190
  });
});
