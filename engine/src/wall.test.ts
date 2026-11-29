import { describe, it, expect } from 'vitest';
import { Wall } from './index.js';

describe('wall', () => {
  it('builds 136 tiles with the right distribution', () => {
    const w = Wall.build(12345);
    expect(w.tiles.length).toBe(136);
    const counts = new Array(34).fill(0);
    for (const t of w.tiles) counts[t.kind]++;
    expect(counts.every((c) => c === 4)).toBe(true);
  });

  it('marks one red five per suit by default', () => {
    const w = Wall.build('seed');
    const reds = w.tiles.filter((t) => t.red);
    expect(reds.length).toBe(3);
    expect(new Set(reds.map((t) => t.kind)).size).toBe(3);
  });

  it('is deterministic for a given seed and differs across seeds', () => {
    const a = Wall.build(42).tiles.map((t) => t.kind).join(',');
    const b = Wall.build(42).tiles.map((t) => t.kind).join(',');
    const c = Wall.build(43).tiles.map((t) => t.kind).join(',');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('deals four hands of 13 and tracks the live wall', () => {
    const w = Wall.build(7);
    const { hands } = w.deal();
    expect(hands.length).toBe(4);
    expect(hands.every((h) => h.length === 13)).toBe(true);
    expect(w.liveRemaining()).toBe(136 - 14 - 52); // 70 draws remain
    expect(w.doraIndicators().length).toBe(1);
  });
});
