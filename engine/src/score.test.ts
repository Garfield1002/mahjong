import { describe, it, expect } from 'vitest';
import { parseHand, kindOf, scoreHand } from './index.js';
import type { ScoreInput } from './types.js';

const counts = (s: string) => parseHand(s).counts;
const names = (r: ReturnType<typeof scoreHand>) => r.yaku.map((y) => y.name);

const base = {
  melds: [],
  roundWind: 27, // East round
  seatWind: 28, // South seat => non-dealer
  doraIndicators: [33], // -> Haku dora, present in none of these hands
  uraIndicators: [],
  aka: 0,
} satisfies Partial<ScoreInput>;

describe('scoreHand', () => {
  it('scores a menzen pinfu ron (1 han 30 fu = 1000)', () => {
    const r = scoreHand({
      ...base,
      concealed: counts('234m 678m 345p 789p 55s'),
      winTile: kindOf('m', 8),
      winType: 'ron',
    } as ScoreInput);
    expect(r.agari).toBe(true);
    expect(names(r)).toContain('Pinfu');
    expect(names(r)).not.toContain('Tanyao');
    expect(r.han).toBe(1);
    expect(r.fu).toBe(30);
    expect(r.points).toBe(1000);
  });

  it('scores chiitoitsu tsumo (3 han 25 fu = 3200 for non-dealer)', () => {
    const r = scoreHand({
      ...base,
      concealed: counts('11m 33m 55p 77p 99s 22s 44z'),
      winTile: kindOf('s', 2),
      winType: 'tsumo',
    } as ScoreInput);
    expect(names(r)).toEqual(expect.arrayContaining(['Chiitoitsu', 'Menzen tsumo']));
    expect(r.han).toBe(3);
    expect(r.fu).toBe(25);
    expect(r.points).toBe(3200);
  });

  it('scores an open yakuhai ron (1 han 30 fu = 1000)', () => {
    const r = scoreHand({
      ...base,
      concealed: counts('234m 456p 678s 99p'),
      melds: [{ type: 'pon', tiles: [33, 33, 33], low: 33 }],
      winTile: kindOf('p', 9),
      winType: 'ron',
    } as ScoreInput);
    expect(names(r).some((n) => n.startsWith('Yakuhai'))).toBe(true);
    expect(r.han).toBe(1);
    expect(r.fu).toBe(30);
    expect(r.points).toBe(1000);
  });

  it('scores kokushi musou as a yakuman (non-dealer ron = 32000)', () => {
    const r = scoreHand({
      ...base,
      concealed: counts('119m 19p 19s 1234567z'),
      winTile: 33,
      winType: 'ron',
    } as ScoreInput);
    expect(r.yakuman).toBe(1);
    expect(r.limit).toBe('Yakuman');
    expect(r.points).toBe(32000);
  });

  it('scores riichi+ippatsu+tsumo+pinfu+dora as mangan (8000 for non-dealer)', () => {
    const r = scoreHand({
      ...base,
      concealed: counts('234m 678m 345p 789p 55s'),
      winTile: kindOf('m', 8),
      winType: 'tsumo',
      riichi: true,
      ippatsu: true,
      doraIndicators: [kindOf('m', 1)], // -> 2m dora, hand has one 2m
    } as ScoreInput);
    expect(r.han).toBe(5);
    expect(r.fu).toBe(20);
    expect(r.limit).toBe('Mangan');
    expect(r.points).toBe(8000);
    expect(names(r)).toEqual(
      expect.arrayContaining(['Riichi', 'Ippatsu', 'Menzen tsumo', 'Pinfu', 'Dora']),
    );
  });

  it('rejects a yakuless open hand (dora alone is not a yaku)', () => {
    const r = scoreHand({
      ...base,
      // open hand, all-simple but kuitan path still needs a yaku; make it non-tanyao
      concealed: counts('234m 567m 789p 11z'),
      melds: [{ type: 'pon', tiles: [kindOf('p', 2), kindOf('p', 2), kindOf('p', 2)], low: kindOf('p', 2) }],
      winTile: kindOf('z', 1),
      winType: 'ron',
      doraIndicators: [kindOf('m', 1)], // 2m dora present, but no yaku
    } as ScoreInput);
    expect(r.agari).toBe(false);
  });
});
