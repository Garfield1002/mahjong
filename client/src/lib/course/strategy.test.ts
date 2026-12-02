import { describe, it, expect } from 'vitest';
import { parseHand, type PlayerView, type Action } from '@mahjong/engine';
import { Coach, shapeGroups } from './strategy';

/** your turn with this 14-tile hand; `riichi`: Ken (seat 2) has declared, with these discards */
function turn(hand: string, opts: { theirs?: string; riichi?: boolean; dora?: string; wall?: number; mine?: string; dealer?: number } = {}): PlayerView {
  const kinds = parseHand(hand).tiles;
  const tiles = kinds.map((kind, id) => ({ kind, red: false, id }));
  const theirs = opts.theirs ? parseHand(opts.theirs).tiles : [];
  const myDiscards = opts.mine ? parseHand(opts.mine).tiles : [];
  const legal: Action[] = tiles.map((t) => ({ type: 'discard', seat: 0, tileId: t.id }));
  return {
    you: 0, phase: 'playing', roundWind: 27, kyoku: 1, honba: 0, riichiSticks: 0, dealer: opts.dealer ?? 0,
    turn: 0, sub: 'action', doraIndicators: [parseHand(opts.dora ?? '1z').tiles[0]!], wallRemaining: opts.wall ?? 60, legal,
    seats: [0, 1, 2, 3].map((seat) => ({
      seat, name: ['You', 'Mika', 'Ken', 'Aya'][seat]!, score: 25000, handCount: 13, riichi: seat === 2 && !!opts.riichi, melds: [],
      discards:
        seat === 2 ? theirs.map((kind, i) => ({ kind, red: false, tsumogiri: false, riichi: !!opts.riichi && i === theirs.length - 1 }))
        : seat === 0 ? myDiscards.map((kind) => ({ kind, red: false, tsumogiri: false, riichi: false }))
        : [],
      ...(seat === 0 ? { hand: tiles, drawnId: tiles.length - 1 } : {}),
    })),
  } as PlayerView;
}
const k = (s: string) => parseHand(s).tiles[0]!;
const throwKind = (v: PlayerView, kind: number): Action => ({ type: 'discard', seat: 0, tileId: v.seats[0]!.hand!.find((t) => t.kind === kind)!.id });
const MID = '1m 1m 1m 1m 1m 1m'; // six discards: past the early game

const plan = (v: PlayerView) => new Coach().update(v)!;
const RIICHI = { theirs: '9s 1m 2p', riichi: true, dealer: 1 };

describe('posture', () => {
  it('folds a far hand against a riichi', () => {
    const p = plan(turn('19m 28p 37s 1234z 5m 5p 6s 9s', RIICHI));
    expect(p.posture).toBe('fold');
    expect(p.why).toMatch(/Ken’s riichi/);
  });
  it('pushes a decent tenpai', () => {
    expect(plan(turn('123m 456p 789s 55m 34s 1z', { ...RIICHI, dora: '4m' })).posture).toBe('attack');
  });
  it('is careful with a cheap tenpai', () => {
    expect(plan(turn('234m 456p 789s 55m 34s 1z', RIICHI)).posture).toBe('careful');
  });
  it('folds a cheap hand one away; a decent one stays careful only as dealer', () => {
    expect(plan(turn('123m 456p 78s 55m 13s 9p 1z', RIICHI)).posture).toBe('fold');
    expect(plan(turn('123m 456p 78s 55m 13s 9p 1z', { ...RIICHI, dora: '4m' })).posture).toBe('fold');
    expect(plan(turn('123m 456p 78s 55m 13s 9p 1z', { ...RIICHI, dora: '4m', dealer: 0 })).posture).toBe('careful');
  });
  it('attacks quietly when nobody is close', () => {
    expect(plan(turn('123m 456p 78s 55m 13s 9p 1z')).label).toBeNull();
  });
});

describe('routes', () => {
  const route = (h: string, o = {}) => plan(turn(h, { mine: MID, ...o })).route;
  it('half flush, full flush', () => {
    expect(route('1235689p 11z 55z 3m 7s 9s').key).toBe('honitsu');
    expect(route('11235678999p 9p 3m 1p').key).toBe('chinitsu');
  });
  it('seven pairs', () => expect(route('1155m 3399p 77s 1z 4z 8s').key).toBe('chiitoi'));
  it('all triplets', () => expect(route('111m 999p 55s 22z 33m 7s 8p').key).toBe('toitoi'));
  it('pure straight', () => expect(route('123456789m 5p 7p 3s 9s 1z').key).toBe('ittsuu'));
  it('three-colour straight', () => expect(route('234m 234p 23s 77p 9s 1z 5z 8m').key).toBe('sanshoku'));
  it('junchan and chanta', () => {
    expect(route('123m 789p 11s 99s 12p 9m 8m').key).toBe('junchan');
    expect(route('123m 789p 11z 99s 12p 9m 5z').key).toBe('chanta');
  });
  it('little three dragons', () => expect(route('55z 66z 77z 123m 45p 9s 1s').key).toBe('shousangen'));
  it('value pair, with riichi stacked', () => {
    const r = route('234m 567p 3489s 77z 1m 9p');
    expect(r.key).toBe('yakuhai');
    expect(r.yaku).toBe('Yakuhai (chun)');
    expect(r.extras).toContain('Riichi');
  });
  it('all simples', () => expect(route('234m 567p 3458s 66m 7p 9m').key).toBe('tanyao'));
  it('otherwise a closed hand for riichi', () => expect(route('123m 567p 1289s 55m 7p 9p 4m').key).toBe('riichi'));
  it('counts dora', () => expect(plan(turn('123m 567p 1289s 55m 7p 9p 4m', { dora: '4m' })).dora).toBe(2));
});

describe('the plan holds, and changes are announced', () => {
  it('a riichi turns the attack into a fold, with the reason', () => {
    const c = new Coach();
    c.update(turn('19m 28p 37s 1234z 5m 5p 6s 9s'));
    expect(c.change).toBeNull();
    c.update(turn('19m 28p 37s 1234z 5m 5p 6s 9s', RIICHI));
    expect(c.change).toMatch(/Plan change: Attack → Fold\. Ken’s riichi/);
  });
});

describe('tactics', () => {
  const move = (v: PlayerView, chosen?: number) => new Coach().move(v, chosen)!;
  it('the route leads: an off-suit tile goes first', () => {
    const m = move(turn('1235689p 11z 55z 3m 7s 9s', { mine: MID }));
    expect([k('3m'), k('7s'), k('9s')]).toContain(m.kind);
    expect(m.why).toMatch(/off-suit|keeps a hand worth/);
    expect(m.more).toBeTruthy();
  });
  it('fold: why the tile is safe', () => {
    expect(move(turn('19m 28p 37s 1234z 5m 5p 6s 9s', RIICHI)).why).toMatch(/Ken threw one/);
  });
  it('tenpai: the waits, and riichi', () => {
    const v = turn('123m 456p 789s 55m 34s 1z');
    v.legal = v.legal.map((a) => (a.type === 'discard' ? { ...a, riichi: true } : a));
    const m = move(v);
    expect(m.act).toMatch(/Riichi/);
    expect(m.why).toMatch(/tenpai on 2 bamboo · 5 bamboo/);
  });
  it('why not the tile you picked, with no counts', () => {
    const m = move(turn('14m 456p 78s 55m 123p 9s 3z'), k('2p'));
    expect(m.why).toMatch(/set you’re building/);
    expect(m.why).not.toMatch(/\d+ tiles/);
  });
});

describe('points, not only wins', () => {
  it('keeps the dora over an equally fast plain tile, and says why', () => {
    // 5m is the dora (indicator 4m): throwing it or the 9p leaves the hand as fast
    const v = turn('234m 678p 345s 11z 5m 9p 7s', { mine: MID, dora: '4m' });
    const c = new Coach();
    const m = c.move(v)!;
    expect(m.kind).not.toBe(k('5m'));
    const why = c.move(v, k('5m'))!.why;
    expect(why).toMatch(/dora|cheaper|worth/);
  });
});

describe('after your move', () => {
  const judged = (v: PlayerView, kind: number) => new Coach().judge(v, throwKind(v, kind));
  it('a risky tile while folding', () => {
    const v = turn('19m 28p 37s 1234z 5m 5p 6s 9s', RIICHI);
    expect(judged(v, k('5p'))!.text).toMatch(/Risky for a fold.*Ken never threw it/);
  });
  it('a flush tile thrown', () => {
    const v = turn('1235689p 11z 55z 3m 7s 9s', { mine: MID });
    expect(judged(v, k('9p'))!.good).toBe(false);
  });
  it('the coach’s own move is fine, and folding right after the switch earns a ✓', () => {
    const c = new Coach();
    c.update(turn('19m 28p 37s 1234z 5m 5p 6s 9s'));
    const v = turn('19m 28p 37s 1234z 5m 5p 6s 9s', RIICHI);
    const pick = c.move(v)!.kind!;
    const verdict = c.judge(v, throwKind(v, pick));
    expect(verdict?.good).toBe(true);
    expect(c.tally.good).toBe(1);
  });
  it('off-plan moves are tallied', () => {
    const c = new Coach();
    const v = turn('19m 28p 37s 1234z 5m 5p 6s 9s', RIICHI);
    c.judge(v, throwKind(v, k('5p')));
    expect(c.tally.off).toHaveLength(1);
  });
});

describe('calls', () => {
  /** Aya (seat 3, on your left) throws `tile`; you hold 13 tiles and may chi it */
  function offered(hand: string, tile: string, chi: string): PlayerView {
    const v = turn(hand + ' 9p', { wall: 50 });
    v.seats[0]!.hand = v.seats[0]!.hand!.slice(0, 13);
    delete (v.seats[0] as { drawnId?: number }).drawnId;
    const kind = k(tile);
    v.seats[3]!.discards = [{ kind, red: false, tsumogiri: false, riichi: false }] as never;
    v.turn = 3;
    v.sub = 'claim' as never;
    v.claim = { tile: { kind, red: false, id: 99 }, from: 3, kinds: ['chi'] } as never;
    v.legal = [{ type: 'pass', seat: 0 }, { type: 'chi', seat: 0, tiles: parseHand(chi).tiles }] as Action[];
    return v;
  }
  it('takes a call that gets closer when a value pair can still fill', () => {
    // East round, East seat: the East pair is a yaku once a third comes
    const v = offered('2m 3m 5p 6p 7p 3s 4s 5s 7s 8s 1z 1z 9m', '4m', '2m 3m');
    expect(new Coach().action(v)?.type).toBe('chi');
  });
  it('passes when both other copies of the pair are gone', () => {
    const v = offered('2m 3m 5p 6p 7p 3s 4s 5s 7s 8s 1z 1z 9m', '4m', '2m 3m');
    v.seats[1]!.discards = parseHand('1z 1z').tiles.map((kind) => ({ kind, red: false, tsumogiri: false, riichi: false })) as never;
    expect(new Coach().action(v)?.type).toBe('pass');
  });
});

describe('the reason knows what is out', () => {
  it('a lone value honor with one already thrown says so', () => {
    // a solid hand and a lone East (East round, East seat); Ken has thrown an East
    const v = turn('2m 3m 4m 5p 6p 7p 3s 4s 6s 7s 9s 9p 9p 1z', { theirs: '1z', dora: '1m' });
    const m = new Coach().move(v);
    expect(m?.kind).toBe(k('1z'));
    expect(m?.why).toMatch(/one is already out/);
  });
});

describe('the coach groups the hand', () => {
  const parts = (hand: string, blocks = 4) => shapeGroups(parseHand(hand).tiles, blocks).map((p) => p.length);
  it('reads sets, a head and two-sided partials, and leaves loners out', () => {
    const g = shapeGroups(parseHand('234m 567p 55s 67s 9m 1z 3p').tiles, 4);
    expect(g).toEqual(expect.arrayContaining([parseHand('234m').tiles, parseHand('567p').tiles, parseHand('55s').tiles, parseHand('67s').tiles]));
    expect(g.flat()).not.toContain(k('1z'));
  });
  it('is quick on a one-suit hand', () => {
    const t = performance.now();
    parts('1112345678999p');
    parts('1223344556678s');
    expect(performance.now() - t).toBeLessThan(200);
  });
  it('seven pairs: pairs only', () => {
    expect(shapeGroups(parseHand('11m 33m 55p 7p 99s 22z 6z').tiles, 4, true).length).toBe(5);
  });
});
