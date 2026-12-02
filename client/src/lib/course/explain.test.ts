import { describe, it, expect } from 'vitest';
import { parseHand, type PlayerView, type Action } from '@mahjong/engine';
import { explainDiscard, roleOf } from './explain';

/** your turn with this 14-tile hand; `riichi`: seat 2 has declared, with these discards */
function turn(hand: string, opts: { theirs?: string; riichi?: boolean; dora?: string; wall?: number } = {}): PlayerView {
  const kinds = parseHand(hand).tiles;
  const tiles = kinds.map((kind, id) => ({ kind, red: false, id }));
  const theirs = opts.theirs ? parseHand(opts.theirs).tiles : [];
  const legal: Action[] = tiles.map((t) => ({ type: 'discard', seat: 0, tileId: t.id }));
  return {
    you: 0, phase: 'playing', roundWind: 27, kyoku: 1, honba: 0, riichiSticks: 0, dealer: 0,
    turn: 0, sub: 'action', doraIndicators: [parseHand(opts.dora ?? '1z').tiles[0]!], wallRemaining: opts.wall ?? 60, legal,
    seats: [0, 1, 2, 3].map((seat) => ({
      seat, name: ['You', 'Mika', 'Ken', 'Aya'][seat]!, score: 25000, handCount: 13, riichi: seat === 2 && !!opts.riichi, melds: [],
      discards: seat === 2 ? theirs.map((kind, i) => ({ kind, red: false, tsumogiri: false, riichi: !!opts.riichi && i === theirs.length - 1 })) : [],
      ...(seat === 0 ? { hand: tiles, drawnId: tiles.length - 1 } : {}),
    })),
  } as PlayerView;
}
const k = (s: string) => parseHand(s).tiles[0]!;

describe('explainDiscard', () => {
  it('names a lonely honor as the one to go', () => {
    const e = explainDiscard(turn('14m 456p 78s 55m 13p 9s 3z 7m'), false)!;
    expect(e.kind).toBe(k('3z'));
    expect(e.text).toMatch(/West wind/);
    expect(e.text).toMatch(/honor/);
  });
  it('says why not a tile from a run', () => {
    const v = turn('14m 456p 78s 55m 123p 9s 3z');
    const e = explainDiscard(v, false, k('2p'))!;
    expect(e.text).toMatch(/2 of circles/);
    expect(e.text).toMatch(/run 1-2-3 of circles/);
    expect(e.text).toMatch(/Throw the West wind instead/);
  });
  it('tenpai: names the waits, and riichi', () => {
    const e = explainDiscard(turn('123m 456p 789s 55m 34s 1z'), true)!;
    expect(e.kind).toBe(k('1z'));
    expect(e.text).toMatch(/tenpai, waiting on 2 of bamboo or 5 of bamboo/);
    expect(e.text).toMatch(/riichi/);
    // and why not break the wait
    expect(explainDiscard(turn('123m 456p 789s 55m 34s 1z'), true, k('4s'))!.text).toMatch(/no longer be tenpai/);
  });
  it('folding against riichi: the safe tile, and why the other is risky', () => {
    const v = turn('19m 28p 37s 1234z 5m 5p 6s 9s', { theirs: '9s 1m 2p', riichi: true });
    const e = explainDiscard(v, false)!;
    expect(e.text).toMatch(/Ken declared riichi/);
    expect(e.text).toMatch(/Ken already threw/);
    expect(explainDiscard(v, false, k('5p'))!.text).toMatch(/risky/);
  });
  it('a dora is kept on a tie', () => {
    const e = explainDiscard(turn('123m 456p 789s 55m 1z 3z 4z', { dora: '2z' }), false, k('3z'))!;
    expect(e.text).toMatch(/dora/);
  });
});

describe('roleOf', () => {
  const c = (s: string) => parseHand(s).counts;
  it('reads triplets, runs, pairs and shapes', () => {
    expect(roleOf(c('555p'), k('5p'))).toMatch(/three 5s of circles/);
    expect(roleOf(c('345p'), k('4p'))).toMatch(/run 3-4-5/);
    expect(roleOf(c('77s'), k('7s'))).toMatch(/pair/);
    expect(roleOf(c('45m'), k('4m'))).toMatch(/4-5 of characters, which waits on a 3 or 6/);
    expect(roleOf(c('12m'), k('1m'))).toMatch(/waits on a 3$/);
    expect(roleOf(c('46m'), k('6m'))).toMatch(/4-6 of characters, which waits on a 5/);
    expect(roleOf(c('4m 9p'), k('9p'))).toBeNull();
  });
});
