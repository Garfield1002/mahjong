import { describe, it, expect } from 'vitest';
import type { HandSummary } from '@mahjong/shared';
import { handFeeling, playFeeling, botStamps, newMemory, tier, LOVE, LAUGH, SHOCKED, ANGRY, GAP_MS, REPLY_COOLDOWN_MS, REPLY_QUIET_MS } from './botreact.js';

const win = (seat: number, from: number, limit = '', yakuman = 0) => ({ seat, from, tsumo: seat === from, han: 0, fu: 0, points: 0, limit, yakuman });
const hand = (...wins: ReturnType<typeof win>[]): HandSummary => ({ wind: 27, kyoku: 1, honba: 0, type: wins.length ? 'win' : 'draw', wins, deltas: [0, 0, 0, 0] });
const always = () => 0; // rnd() = 0: every chance hits, the first candidate is picked
const never = () => 0.99;
const at = (h: HandSummary, hands: number, now: number, handKey = `k${hands}`) => ({ kind: 'hand' as const, hand: h, handKey, hands, now });

describe('bot reacts: how a bot feels', () => {
  it('sizes a win by its limit, the same for dealer and non-dealer', () => {
    expect([win(0, 1), win(0, 1, 'Mangan'), win(0, 1, 'Haneman'), win(0, 1, 'Baiman'), win(0, 1, 'Kazoe yakuman'), win(0, 1, 'Yakuman', 1)].map(tier)).toEqual([0, 1, 2, 2, 3, 3]);
  });
  it('about its own wins', () => {
    expect(handFeeling(1, hand(win(1, 2, 'Mangan')))).toMatchObject({ r: LOVE });
    expect(handFeeling(1, hand(win(1, 1, 'Yakuman', 1)))).toMatchObject({ r: LOVE, strong: true });
    expect(handFeeling(1, hand(win(1, 2)))).toMatchObject({ r: LAUGH, chance: 0.07 }); // a small ron: rarely
    expect(handFeeling(1, hand(win(1, 1)))).toBeNull(); // a small tsumo: nothing
  });
  it('about dealing in, and paying for tsumo', () => {
    expect(handFeeling(2, hand(win(1, 2, 'Mangan')))).toMatchObject({ r: SHOCKED });
    expect(handFeeling(2, hand(win(1, 2)))).toBeNull();
    expect(handFeeling(3, hand(win(1, 2, 'Baiman')))).toBeNull(); // someone else dealt in
    expect(handFeeling(3, hand(win(1, 1, 'Mangan')))).toBeNull(); // a mangan tsumo: no fuss
    expect(handFeeling(3, hand(win(1, 1, 'Haneman')))).toMatchObject({ r: ANGRY });
    expect(handFeeling(3, hand(win(1, 1, 'Yakuman', 1)))).toMatchObject({ r: SHOCKED, strong: true });
    expect(handFeeling(0, hand())).toBeNull(); // a draw
  });
  it('during play: only a double riichi (after its cut-in) or the third dora', () => {
    const ctx = { doubleRiichi: [false, true, false, false], doraCount: 1 };
    expect(playFeeling(0, { type: 'riichi', seat: 1 }, ctx)).toMatchObject({ r: SHOCKED, delay: [1900, 2600] });
    expect(playFeeling(1, { type: 'riichi', seat: 1 }, ctx)).toBeNull();
    expect(playFeeling(0, { type: 'riichi', seat: 2 }, ctx)).toBeNull();
    expect(playFeeling(0, { type: 'dora', indicator: 5 }, { ...ctx, doraCount: 2 })).toBeNull();
    expect(playFeeling(0, { type: 'dora', indicator: 5 }, { ...ctx, doraCount: 3 })).toMatchObject({ r: SHOCKED });
  });
});

describe('bot reacts: when they stamp', () => {
  // seat 1 won a haneman tsumo: 1 loves it, 2 and 3 paid (angry)
  const haneTsumo = hand(win(1, 1, 'Haneman'));

  it('one bot per moment; a second only sometimes, and well after', () => {
    expect(botStamps([1, 2, 3], newMemory(), at(haneTsumo, 1, 0), never)).toEqual([]);
    const s = botStamps([1, 2, 3], newMemory(), at(haneTsumo, 1, 0), always);
    expect(s).toHaveLength(2); // rnd 0 also passes the second's chance
    expect(s[1]!.delay - s[0]!.delay).toBeGreaterThanOrEqual(1500);
    // with the second's roll failing: just one
    let n = 0;
    const firstOnly = () => (n++ === 3 ? 0.99 : 0); // rolls: pick, chance, delay, second-chance
    expect(botStamps([1, 2, 3], newMemory(), at(haneTsumo, 1, 0), firstOnly)).toHaveLength(1);
  });

  it('a table-wide gap of two hands and a minute, except a yakuman', () => {
    const mem = newMemory();
    expect(botStamps([1], mem, at(haneTsumo, 1, 0), always)).toHaveLength(1);
    expect(botStamps([1], mem, at(haneTsumo, 2, GAP_MS), always)).toEqual([]); // one hand later
    expect(botStamps([1], mem, at(haneTsumo, 3, GAP_MS - 1), always)).toEqual([]); // too soon
    expect(botStamps([1], mem, at(hand(win(1, 1, 'Yakuman', 1)), 2, 1000), always)).toHaveLength(1); // a yakuman
    expect(botStamps([1], mem, at(haneTsumo, 4, 1000 + GAP_MS), always)).toHaveLength(1);
  });

  it('at most once a hand per bot', () => {
    const mem = newMemory();
    const dr = { kind: 'play' as const, events: [{ type: 'riichi' as const, seat: 0 }], handKey: 'h', hands: 0, now: 0, doubleRiichi: [true, false, false, false], doraCount: 1 };
    expect(botStamps([1], mem, dr, always)).toHaveLength(1);
    expect(botStamps([1], mem, at(hand(win(1, 1, 'Yakuman', 1)), 5, 1e6, 'h'), always)).toEqual([]);
  });

  it('a failed roll does not use up the gap', () => {
    const mem = newMemory();
    expect(botStamps([1], mem, at(haneTsumo, 1, 0), never)).toEqual([]);
    expect(botStamps([1], mem, at(haneTsumo, 2, 1), always)).toHaveLength(1);
  });

  it('nobody with a reason, nobody stamps', () => {
    expect(botStamps([2, 3], newMemory(), at(hand(win(1, 1, 'Mangan')), 1, 0), always)).toEqual([]);
    expect(botStamps([], newMemory(), at(haneTsumo, 1, 0), always)).toEqual([]);
  });
});

describe('bot reacts: answering a person', () => {
  const ask = (mem: ReturnType<typeof newMemory>, now: number, r = LAUGH, rnd = always) => botStamps([1, 2, 3], mem, { kind: 'reply', from: 0, r, now }, rnd);

  it('one bot, the same face, now and then', () => {
    expect(ask(newMemory(), 1e6)).toEqual([expect.objectContaining({ r: LAUGH })]);
    expect(ask(newMemory(), 1e6, LOVE)[0]!.r).toBe(LOVE);
    expect(ask(newMemory(), 1e6, SHOCKED)[0]!.r).toBe(SHOCKED);
    expect(ask(newMemory(), 1e6, ANGRY)).toEqual([]); // never laughs at anger
    expect(ask(newMemory(), 1e6, LAUGH, never)).toEqual([]);
    expect(botStamps([0], newMemory(), { kind: 'reply', from: 0, r: LAUGH, now: 1e6 }, always)).toEqual([]); // not to itself
  });

  it('once a minute for the whole table, and only to a stamp that broke a silence', () => {
    const mem = newMemory();
    expect(ask(mem, 1e6)).toHaveLength(1);
    // a person stamping steadily every 2 s never breaks a silence again
    let got = 0;
    for (let t = 1e6 + 2000; t < 1e6 + 5 * 60_000; t += 2000) got += ask(mem, t).length;
    expect(got).toBe(0);
    // after a quiet spell (and past the cooldown), one more answer
    const later = 1e6 + 5 * 60_000 - 2000 + REPLY_QUIET_MS;
    expect(ask(mem, later)).toHaveLength(1);
    expect(ask(mem, later + REPLY_QUIET_MS + 1)).toEqual([]); // cooldown
    expect(ask(mem, later + REPLY_COOLDOWN_MS)).toHaveLength(1);
  });
});
