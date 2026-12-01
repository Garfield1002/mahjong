import { describe, it, expect } from 'vitest';
import type { HandSummary } from '@mahjong/shared';
import { handFeeling, playFeeling, botStamps, newMemory, LOVE, LAUGH, SHOCKED, ANGRY, REPLY_COOLDOWN_MS, DELAY_MIN_MS, DELAY_MAX_MS } from './botreact.js';

const win = (seat: number, from: number, points: number, yakuman = 0) => ({ seat, from, tsumo: seat === from, han: 0, fu: 0, points, limit: '', yakuman });
const hand = (...wins: ReturnType<typeof win>[]): HandSummary => ({ wind: 27, kyoku: 1, honba: 0, type: wins.length ? 'win' : 'draw', wins, deltas: [0, 0, 0, 0] });
const always = () => 0; // rnd() = 0: every chance hits
const never = () => 0.99;

describe('bot reacts: how a bot feels', () => {
  it('about its own wins', () => {
    expect(handFeeling(1, hand(win(1, 2, 8000)))).toEqual({ r: LOVE, strong: false });
    expect(handFeeling(1, hand(win(1, 1, 32000, 1)))).toEqual({ r: LOVE, strong: true });
    expect(handFeeling(1, hand(win(1, 2, 2000)))).toEqual({ r: LAUGH, strong: false }); // someone dealt in
    expect(handFeeling(1, hand(win(1, 1, 2000)))).toBeNull(); // a small tsumo: nothing
  });
  it('about dealing in, and paying for tsumo', () => {
    expect(handFeeling(2, hand(win(1, 2, 12000)))).toEqual({ r: SHOCKED, strong: false });
    expect(handFeeling(2, hand(win(1, 2, 3900)))).toBeNull();
    expect(handFeeling(3, hand(win(1, 2, 12000)))).toBeNull(); // someone else dealt in
    expect(handFeeling(3, hand(win(1, 1, 8000)))).toEqual({ r: ANGRY, strong: false });
    expect(handFeeling(3, hand(win(1, 1, 32000, 1)))).toEqual({ r: SHOCKED, strong: true });
    expect(handFeeling(0, hand())).toBeNull(); // a draw
  });
  it('during play: only a double riichi or the third dora', () => {
    const ctx = { doubleRiichi: [false, true, false, false], doraCount: 1 };
    expect(playFeeling(0, { type: 'riichi', seat: 1 }, ctx)).toEqual({ r: SHOCKED, strong: false });
    expect(playFeeling(1, { type: 'riichi', seat: 1 }, ctx)).toBeNull(); // its own riichi
    expect(playFeeling(0, { type: 'riichi', seat: 2 }, ctx)).toBeNull(); // a plain riichi
    expect(playFeeling(0, { type: 'dora', indicator: 5 }, { ...ctx, doraCount: 2 })).toBeNull();
    expect(playFeeling(0, { type: 'dora', indicator: 5 }, { ...ctx, doraCount: 3 })).toEqual({ r: SHOCKED, strong: false });
  });
});

describe('bot reacts: when they stamp', () => {
  const big = { kind: 'hand' as const, hand: hand(win(1, 2, 12000)), handKey: 'E1-0' };

  it('only some of the time, after a human-like pause', () => {
    expect(botStamps([1, 2], newMemory(), big, never)).toEqual([]);
    const s = botStamps([1, 2, 3], newMemory(), big, always);
    expect(s.map((x) => [x.seat, x.r])).toEqual([[1, LOVE], [2, SHOCKED]]); // seat 3 has nothing to feel
    for (const x of s) expect(x.delay).toBeGreaterThanOrEqual(DELAY_MIN_MS), expect(x.delay).toBeLessThanOrEqual(DELAY_MAX_MS);
  });

  it('at most once a hand per bot', () => {
    const mem = newMemory();
    const dr = { kind: 'play' as const, events: [{ type: 'riichi' as const, seat: 0 }], handKey: 'E1-0', doubleRiichi: [true, false, false, false], doraCount: 1 };
    expect(botStamps([1], mem, dr, always)).toHaveLength(1);
    expect(botStamps([1], mem, big, always)).toEqual([]); // same hand: already reacted
    expect(botStamps([1], mem, { ...big, handKey: 'E2-0' }, always)).toHaveLength(1);
  });

  it('only real bots: no seat played for an absent person is ever passed in, and none acts unasked', () => {
    expect(botStamps([], newMemory(), big, always)).toEqual([]);
  });

  it('answers a person sometimes, with a cooldown, never itself', () => {
    const mem = newMemory();
    const ask = (now: number, r = LAUGH) => botStamps([1, 2], mem, { kind: 'reply', from: 2, r, now }, always);
    expect(ask(50_000)).toEqual([expect.objectContaining({ seat: 1, r: LAUGH })]); // seat 2 sent it
    expect(ask(50_000 + REPLY_COOLDOWN_MS - 1)).toEqual([]);
    expect(ask(50_000 + REPLY_COOLDOWN_MS, LOVE)).toEqual([expect.objectContaining({ seat: 1, r: LOVE })]);
    expect(ask(50_000 + REPLY_COOLDOWN_MS, ANGRY)).toEqual([]); // still cooling down
    expect(botStamps([1], newMemory(), { kind: 'reply', from: 0, r: ANGRY, now: 1e6 }, always)[0]!.r).toBe(LAUGH);
    expect(botStamps([1], newMemory(), { kind: 'reply', from: 0, r: LAUGH, now: 1e6 }, never)).toEqual([]);
  });
});
