import { describe, expect, it } from 'vitest';
import { parseHand } from '@mahjong/engine';
import { DEFAULTS, fuFor, missing, newGame, newRound, play, seatWind, standings, type Game, type Round } from './physical';
import { newTile, type Situation } from './scan/hand';

const game = (rounds: Round[], rules = {}): Game => ({ ...newGame(['A', 'B', 'C', 'D'], { ...DEFAULTS, ...rules }), rounds });
const win = (seat: number, from: number | null, han: number, fu = 30, riichi: number[] = []) => newRound('win', { from, riichi, wins: [{ seat, han, fu, yakuman: 0 }] });
const S: Situation = { tsumo: false, seat: 27, round: 27, riichi: 0, ippatsu: false, last: false, kan: false, first: false, honba: 0, sticks: 0 };
const saved = (t: string, s = {}) => ({ hand: parseHand(t).tiles.map((k) => newTile(k)), dora: [], ura: [], win: null, s: { ...S, ...s } });

describe('a round', () => {
  it('ron: the discarder pays, the winds turn', () => {
    const { now, steps } = play(game([win(1, 0, 3)]));
    expect(steps[0]!.deltas).toEqual([-3900, 3900, 0, 0]);
    expect(now).toMatchObject({ dealer: 1, kyoku: 2, honba: 0, wind: 27 });
    expect([0, 1, 2, 3].map((s) => seatWind(s, now.dealer))).toEqual([30, 27, 28, 29]);
  });
  it('the dealer wins: same winds, one honba, worth 300 next', () => {
    const { now, steps } = play(game([win(0, null, 5), win(2, 3, 1)]));
    expect(steps[0]!.deltas).toEqual([12000, -4000, -4000, -4000]);
    expect(steps[1]!.before).toMatchObject({ dealer: 0, honba: 1 });
    expect(steps[1]!.deltas).toEqual([0, 0, 1300, -1300]);
    expect(now).toMatchObject({ dealer: 1, honba: 0 });
  });
  it('riichi sticks stay through a draw and go to the next winner', () => {
    const { steps, now } = play(game([newRound('draw', { riichi: [2], tenpai: [2] }), win(3, 1, 2, 30, [1])]));
    expect(steps[0]!.deltas).toEqual([-1000, -1000, 2000, -1000]);
    expect(steps[1]!.before).toMatchObject({ sticks: 1, honba: 1, dealer: 1 });
    expect(steps[1]!.deltas).toEqual([0, -2300 - 1000, 0, 2300 + 2000]);
    expect(now.sticks).toBe(0);
  });
  it('double ron: honba and sticks to the first after the discarder', () => {
    const r = newRound('win', { from: 2, riichi: [0], wins: [{ seat: 1, han: 1, fu: 30, yakuman: 0 }, { seat: 3, han: 2, fu: 30, yakuman: 0 }] });
    const { steps } = play(game([newRound('abort'), r]));
    expect(steps[1]!.deltas).toEqual([-1000, 1000, -3300, 3300]);
  });
  it('an abortive draw keeps the dealer; a noten dealer passes with honba', () => {
    expect(play(game([newRound('abort')])).now).toMatchObject({ dealer: 0, honba: 1 });
    expect(play(game([newRound('draw')])).now).toMatchObject({ dealer: 1, honba: 1 });
  });
  it('nagashi mangan replaces the tenpai payments', () => {
    expect(play(game([newRound('draw', { nagashi: [1], tenpai: [0] })])).steps[0]!.deltas).toEqual([-4000, 8000, -2000, -2000]);
  });
  it('chombo: a mangan paid out, the hand replayed, its riichi taken back', () => {
    const { steps, now } = play(game([newRound('chombo', { seat: 1, riichi: [2] })]));
    expect(steps[0]!.deltas).toEqual([4000, -8000, 2000, 2000]);
    expect(now).toMatchObject({ dealer: 0, honba: 0, sticks: 0, kyoku: 1 });
    expect(play(game([newRound('chombo', { seat: 0 })])).steps[0]!.deltas).toEqual([-12000, 4000, 4000, 4000]);
  });
  it('points set by hand move nothing else', () => {
    expect(play(game([newRound('adjust', { deltas: [100, 0, 0, -100] })])).now).toMatchObject({ dealer: 0, honba: 0, scores: [25100, 25000, 25000, 24900] });
  });
  it('says what is missing', () => {
    expect(missing(newRound('win'))).toBe('No winner');
    expect(missing(win(0, null, 0))).toBe('No score yet');
    expect(missing(win(0, 0, 1))).not.toBe('');
    expect(missing(win(0, 1, 1))).toBe('');
  });
  it('offers only fu that exist', () => {
    expect(fuFor(1, false)).not.toContain(25);
    expect(fuFor(2, true)).toContain(20);
    expect(fuFor(2, false)).not.toContain(20);
  });
});

describe('a corrected round', () => {
  it('moves the winds and honba of every later one', () => {
    const later = win(2, 1, 1);
    const wrong = play(game([win(1, 3, 1), later]));
    const right = play(game([win(0, 3, 1), later]));
    expect(wrong.steps[1]!.before.dealer).toBe(1);
    expect(right.steps[1]!.before).toMatchObject({ dealer: 0, honba: 1 });
    expect(right.steps[1]!.deltas).toEqual([0, -1300, 1300, 0]);
  });
  it('a scanned hand is scored again in its new seat', () => {
    // a triplet of West: worth a yaku only to the West seat
    const hand = saved('234m567p678s333z1p1p'.replace('1p1p', '11p'), { riichi: 1, seat: 29 });
    const r = newRound('win', { from: 1, riichi: [2], wins: [{ seat: 2, han: 2, fu: 40, yakuman: 0, hand }] });
    expect(play(game([r])).steps[0]!.wins[0]!.han).toBe(2);
    expect(play(game([newRound('draw'), r])).steps[1]!.wins[0]!.han).toBe(1);
  });
});

describe('a scanned hand follows its round', () => {
  const at = (r: Round) => play(game([r])).steps[0]!.wins[0]!;
  const pinfu = saved('234567m345p678s55p', { riichi: 1 });
  const r = newRound('win', { from: 0, riichi: [1], wins: [{ seat: 1, han: 3, fu: 30, yakuman: 0, hand: pinfu }] });
  it('riichi is the winner\'s own', () => {
    const had = at(r).han;
    expect(at({ ...r, wins: [{ ...r.wins[0]!, seat: 2 }] }).han).toBe(had - 1);
    expect(at({ ...r, riichi: [1, 2], wins: [{ ...r.wins[0]!, seat: 2 }] }).han).toBe(had);
  });
  it('without a yaku, it says so', () => {
    const only = { ...r, wins: [{ ...r.wins[0]!, hand: saved('123m456p789s234s99m', { riichi: 1 }) }] };
    const bare = { ...only, wins: [{ ...only.wins[0]!, hand: saved('111m456p789s234s99m', { riichi: 1 }) }] };
    expect(at(bare).noYaku).toBe(false);
    expect(at({ ...bare, riichi: [] }).noYaku).toBe(true);
  });
  it('after a kan does not become robbing one', () => {
    const kan = { ...saved('222m345p678s234s55p', { tsumo: true, kan: true }) };
    expect(at({ ...r, riichi: [], wins: [{ ...r.wins[0]!, hand: kan }] }).han).toBe(1);
  });
});

describe('the end', () => {
  it('points adjusted after it leave it ended; going on is for good', () => {
    const g = game([...pass(7), win(1, 0, 5), newRound('adjust', { deltas: [100, 0, 0, 0] })]);
    expect(play(g).over).toBe(true);
    expect(play({ ...g, goOn: true, rounds: [...g.rounds, newRound('draw')] }).over).toBe(false);
  });
  const pass = (n: number) => Array.from({ length: n }, () => newRound('draw'));
  it('South 4, someone at 30 000', () => {
    expect(play(game([...pass(7), win(1, 0, 5)]))).toMatchObject({ over: true });
    expect(play(game([...pass(7), win(1, 0, 1)]))).toMatchObject({ over: false, now: { wind: 29, kyoku: 1 } });
    expect(play(game([...pass(3), win(1, 0, 5)], { length: 'tonpuusen' })).over).toBe(true);
  });
  it('the last dealer stops when first, plays on when not', () => {
    expect(play(game([...pass(7), win(3, 0, 5)])).over).toBe(true);
    expect(play(game([win(1, 0, 8), ...pass(6), win(3, 0, 1)])).over).toBe(false);
  });
  it('below zero, unless the table goes on', () => {
    const g = game([newRound('win', { from: 0, wins: [{ seat: 1, han: 13, fu: 0, yakuman: 1 }] })]);
    expect(play(g).over).toBe(true);
    expect(play({ ...g, goOn: true }).over).toBe(false);
    expect(play({ ...g, rules: { ...g.rules, bust: false } }).over).toBe(false);
  });
  it('a bust put right by hand is no bust', () => {
    const slip = newRound('adjust', { deltas: [-26000, 0, 0, 0] });
    expect(play(game([slip])).over).toBe(true);
    expect(play(game([slip, newRound('adjust', { deltas: [26000, 0, 0, 0] })])).over).toBe(false);
  });
  it('final points add up to zero, leftover sticks to first', () => {
    const g = game([win(1, 0, 5), newRound('draw', { riichi: [0] })]);
    const s = standings(g, play(g).now);
    expect(s[0]).toMatchObject({ seat: 1, score: 25000 + 8000 + 1000, final: 4 + 20 + 20 });
    expect(s.reduce((a, x) => a + x.final, 0)).toBeCloseTo(0);
  });
});
