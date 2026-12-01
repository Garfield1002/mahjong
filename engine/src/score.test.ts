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

  it('scores sanshoku doujun + pinfu (closed ron, 3 han 30 fu = 3900)', () => {
    const r = scoreHand({
      ...base,
      concealed: counts('234m 678m 234p 234s 99s'),
      winTile: kindOf('m', 8),
      winType: 'ron',
    } as ScoreInput);
    expect(names(r)).toEqual(expect.arrayContaining(['Sanshoku doujun', 'Pinfu']));
    expect(r.han).toBe(3);
    expect(r.fu).toBe(30);
    expect(r.points).toBe(3900);
  });

  it('scores ittsuu + pinfu (closed ron, 3 han 30 fu = 3900)', () => {
    const r = scoreHand({
      ...base,
      concealed: counts('123m 456m 789m 234p 99s'),
      winTile: kindOf('p', 2),
      winType: 'ron',
    } as ScoreInput);
    expect(names(r)).toEqual(expect.arrayContaining(['Ittsuu', 'Pinfu']));
    expect(r.han).toBe(3);
  });

  it('scores junchan + sanshoku + pinfu as haneman (6 han = 12000)', () => {
    // 78m winning on 9m is ryanmen (6-9 wait), so pinfu applies: 3 + 2 + 1 = 6 han
    const r = scoreHand({
      ...base,
      concealed: counts('123m 789m 123p 123s 99p'),
      winTile: kindOf('m', 9),
      winType: 'ron',
    } as ScoreInput);
    expect(names(r)).toEqual(expect.arrayContaining(['Junchan', 'Sanshoku doujun', 'Pinfu']));
    expect(r.han).toBe(6);
    expect(r.limit).toBe('Haneman');
    expect(r.points).toBe(12000);
  });

  it('scores chinitsu + pinfu as haneman (7 han = 12000)', () => {
    const r = scoreHand({
      ...base,
      concealed: counts('123m 345m 567m 789m 99m'),
      winTile: kindOf('m', 3),
      winType: 'ron',
    } as ScoreInput);
    expect(names(r)).toEqual(expect.arrayContaining(['Chinitsu', 'Pinfu']));
    expect(r.han).toBe(7);
    expect(r.limit).toBe('Haneman');
    expect(r.points).toBe(12000);
  });

  it('scores chiitoitsu + tanyao + tsumo (4 han 25 fu = 6400)', () => {
    const r = scoreHand({
      ...base,
      concealed: counts('22m 33m 44p 55p 66s 77s 88s'),
      winTile: kindOf('s', 8),
      winType: 'tsumo',
    } as ScoreInput);
    expect(names(r)).toEqual(expect.arrayContaining(['Chiitoitsu', 'Tanyao', 'Menzen tsumo']));
    expect(r.han).toBe(4);
    expect(r.fu).toBe(25);
    expect(r.points).toBe(6400);
  });

  it('scores toitoi + sanankou, capped to mangan with kiriage off (4 han 50 fu = 8000)', () => {
    const r = scoreHand({
      ...base,
      concealed: counts('111m 333m 555s 77z'),
      melds: [{ type: 'pon', tiles: [kindOf('p', 9), kindOf('p', 9), kindOf('p', 9)], low: kindOf('p', 9) }],
      winTile: kindOf('m', 1),
      winType: 'tsumo',
    } as ScoreInput);
    expect(names(r)).toEqual(expect.arrayContaining(['Toitoi', 'Sanankou']));
    expect(r.han).toBe(4);
    expect(r.limit).toBe('Mangan');
    expect(r.points).toBe(8000);
  });

  it('scores honitsu + yakuhai (closed ron, 4 han 40 fu = mangan 8000)', () => {
    const r = scoreHand({
      ...base,
      concealed: counts('123m 345m 678m 22m 555z'),
      winTile: kindOf('z', 5),
      winType: 'ron',
      doraIndicators: [],
    } as ScoreInput);
    expect(names(r)).toContain('Honitsu');
    expect(names(r).some((n) => n.startsWith('Yakuhai'))).toBe(true);
    expect(r.han).toBe(4);
    expect(r.limit).toBe('Mangan');
  });

  it('scores shousangen + two yakuhai (open, 4 han)', () => {
    const r = scoreHand({
      ...base,
      concealed: counts('123m 456p 77z'),
      melds: [
        { type: 'pon', tiles: [31, 31, 31], low: 31 },
        { type: 'pon', tiles: [32, 32, 32], low: 32 },
      ],
      winTile: kindOf('m', 3),
      winType: 'ron',
      doraIndicators: [],
    } as ScoreInput);
    expect(names(r)).toContain('Shousangen');
    expect(names(r).filter((n) => n.startsWith('Yakuhai')).length).toBe(2);
    expect(r.han).toBe(4);
  });

  it('scores daisangen as a yakuman (non-dealer ron = 32000)', () => {
    const r = scoreHand({
      ...base,
      concealed: counts('555z 666z 777z 234p 11m'),
      winTile: kindOf('p', 2),
      winType: 'ron',
    } as ScoreInput);
    expect(r.yakuman).toBe(1);
    expect(names(r)).toContain('Daisangen');
    expect(r.points).toBe(32000);
  });

  it('scores tsuuiisou + daisangen as a double yakuman (64000)', () => {
    const r = scoreHand({
      ...base,
      concealed: counts('111z 555z 666z 777z 22z'),
      winTile: kindOf('z', 1),
      winType: 'ron',
    } as ScoreInput);
    expect(r.yakuman).toBe(2);
    expect(names(r)).toEqual(expect.arrayContaining(['Tsuuiisou', 'Daisangen']));
    expect(r.points).toBe(64000);
  });

  it('kokushi 13-wait: double only where the rule says so (Tenhou: single)', () => {
    expect(scoreHand({ ...base, concealed: counts('119m 19p 19s 1234567z'), winTile: kindOf('m', 1), winType: 'ron' } as ScoreInput).yakuman).toBe(1);
    const r = scoreHand({
      ...base,
      doubleYakuman: true,
      concealed: counts('119m 19p 19s 1234567z'),
      winTile: kindOf('m', 1), // the tile that paired up -> 13-sided wait
      winType: 'ron',
    } as ScoreInput);
    expect(r.yakuman).toBe(2);
    expect(names(r)).toContain('Kokushi musou juusan menmachi');
  });

  it('suuankou tanki: double only where the rule says so (Tenhou: single, as its logs pay 32000)', () => {
    expect(scoreHand({ ...base, concealed: counts('111m 333m 555p 777s 99m'), winTile: kindOf('m', 9), winType: 'tsumo' } as ScoreInput).yakuman).toBe(1);
    const r = scoreHand({
      ...base,
      doubleYakuman: true,
      concealed: counts('111m 333m 555p 777s 99m'),
      winTile: kindOf('m', 9), // completes the pair -> tanki
      winType: 'tsumo',
    } as ScoreInput);
    expect(r.yakuman).toBe(2);
    expect(names(r)).toContain('Suuankou tanki');
  });

  it('junsei chuuren: double only where the rule says so (Tenhou: single)', () => {
    expect(scoreHand({ ...base, concealed: counts('11123456789995m'), winTile: kindOf('m', 5), winType: 'tsumo' } as ScoreInput).yakuman).toBe(1);
    const r = scoreHand({
      ...base,
      doubleYakuman: true,
      concealed: counts('11123456789995m'),
      winTile: kindOf('m', 5),
      winType: 'tsumo',
    } as ScoreInput);
    expect(r.yakuman).toBe(2);
    expect(names(r)).toContain('Junsei chuuren poutou');
  });

  it('counts dora and aka as separate lines, both into han', () => {
    const r = scoreHand({
      ...base,
      concealed: counts('234m 678m 234p 234s 99s'),
      winTile: kindOf('m', 8),
      winType: 'ron',
      aka: 1,
      doraIndicators: [kindOf('m', 1)], // -> 2m dora, hand has one 2m
    } as ScoreInput);
    expect(r.yaku.find((y) => y.name === 'Dora')?.han).toBe(1);
    expect(r.yaku.find((y) => y.name === 'Aka dora')?.han).toBe(1);
    expect(r.han).toBe(5); // sanshoku(2) + pinfu(1) + dora(1) + aka(1)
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
