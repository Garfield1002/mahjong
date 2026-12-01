import { describe, it, expect } from 'vitest';
import { parseHand } from '@mahjong/engine';
import type { PlayerView } from '@mahjong/engine';
import { waitsOf } from './waits';

const disc = (s: string) => parseHand(s).tiles.map((kind) => ({ kind, red: false, tsumogiri: false, riichi: false }));
function view(hand: string, opts: { mine?: string; theirs?: string; ind?: number[] } = {}): PlayerView {
  const tiles = parseHand(hand).tiles.map((kind, id) => ({ kind, red: false, id }));
  return {
    you: 0, phase: 'playing', roundWind: 27, kyoku: 1, honba: 0, riichiSticks: 0, dealer: 1,
    turn: 1, sub: 'action', doraIndicators: opts.ind ?? [], wallRemaining: 40, legal: [],
    seats: [0, 1, 2, 3].map((seat) => ({
      seat, name: '', score: 25000, handCount: 13, riichi: false, melds: [],
      discards: seat === 0 ? disc(opts.mine ?? '') : seat === 1 ? disc(opts.theirs ?? '') : [],
      ...(seat === 0 ? { hand: tiles } : {}),
    })),
  } as PlayerView;
}

describe('waitsOf', () => {
  it('lists a two-sided wait with the tiles still unseen', () => {
    // 23m waits on 1m/4m; one 4m is in a pond, one 1m is a dora indicator
    const w = waitsOf(view('23m456p789s11122z', { theirs: '4m', ind: [0] }))!;
    expect(w.waits).toEqual([{ kind: 0, left: 3 }, { kind: 3, left: 3 }]);
    expect(w.furiten).toBe(false);
  });
  it('flags furiten when a wait is in my own pond', () => {
    const w = waitsOf(view('23m456p789s11122z', { mine: '1m' }))!;
    expect(w.furiten).toBe(true);
  });
  it('flags furiten after letting a winning tile go by (the engine locks ron)', () => {
    const w = waitsOf({ ...view('23m456p789s11122z'), furitenLock: true })!;
    expect(w.furiten).toBe(true);
  });
  it('nothing when not tenpai, or while holding a drawn tile', () => {
    expect(waitsOf(view('139m456p789s11122z'))).toBeNull();
    expect(waitsOf(view('23m456p789s11122z5z'))).toBeNull();
  });
});
