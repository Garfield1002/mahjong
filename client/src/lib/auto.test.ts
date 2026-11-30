import { describe, it, expect, vi, beforeEach } from 'vitest';
import { writable, get } from 'svelte/store';
import type { PlayerView } from '@mahjong/engine';

// the auto layer reacts to the net view store and sends actions: mock both
const sent: any[] = [];
vi.mock('./net', () => ({
  view: writable<PlayerView | null>(null),
  sendAction: (a: any) => sent.push(a),
}));

const net = await import('./net');
const { installAutoPlay, queuedDiscard, premoveCanceled, auto } = await import('./auto');
installAutoPlay();

const m = (r: number) => r - 1;
let wall = 60;

/** my turn, having just drawn `drawnKind` (id 99), with `kinds` (ids 0..) in hand */
function myDraw(kinds: number[], drawnKind: number): PlayerView {
  const hand = [...kinds.map((kind, id) => ({ kind, red: false, id })), { kind: drawnKind, red: false, id: 99 }];
  return {
    you: 0, phase: 'playing', roundWind: 27, kyoku: 1, honba: 0, riichiSticks: 0, dealer: 0,
    turn: 0, sub: 'action', doraIndicators: [], wallRemaining: wall--,
    legal: hand.map((t) => ({ type: 'discard', seat: 0, tileId: t.id })),
    seats: [0, 1, 2, 3].map((seat) => ({
      seat, name: '', score: 25000, handCount: 13, riichi: false, melds: [], discards: [],
      ...(seat === 0 ? { hand, drawnId: 99 } : {}),
    })),
  } as PlayerView;
}

describe('premove vs the draw', () => {
  beforeEach(() => {
    sent.length = 0;
    premoveCanceled.set(null);
    auto.set({ win: false, passCalls: false, tsumogiri: false });
  });

  it('fires the premove when the draw is unrelated', () => {
    queuedDiscard.set(0); // 1m
    (net.view as any).set(myDraw([m(1), 27, 31], m(7)));
    expect(sent).toEqual([{ type: 'discard', seat: 0, tileId: 0 }]);
    expect(get(premoveCanceled)).toBeNull();
  });

  it('cancels when the draw pairs the premove tile', () => {
    queuedDiscard.set(0); // 1m, draw 1m
    (net.view as any).set(myDraw([m(1), 27, 31], m(1)));
    expect(sent).toEqual([]);
    expect(get(queuedDiscard)).toBeNull();
    expect(get(premoveCanceled)).toEqual({ premove: m(1), drawn: m(1), impact: 'pair' });
  });

  it('cancels when the two could share a run, and skips auto-tsumogiri that turn', () => {
    auto.set({ win: false, passCalls: false, tsumogiri: true });
    queuedDiscard.set(0); // 4m premove, draw 6m (no 5m held)
    (net.view as any).set(myDraw([m(4), 27, 31], m(6)));
    expect(sent).toEqual([]);
    expect(get(premoveCanceled)?.impact).toBe('run');
  });
});
