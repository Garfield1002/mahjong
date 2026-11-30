import { describe, it, expect, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import {
  intentOf, isSet, hitChance, drawsLeft, liveInfo, arrange,
  groups, activeGroup, tapTile, closeGroup, syncGroups, armedClaim, toggleArmed,
} from './groups';
import type { PlayerView } from '@mahjong/engine';

// kinds: 0-8 man, 9-17 pin, 18-26 sou, 27+ honors
const m = (r: number) => r - 1;
const p = (r: number) => 9 + r - 1;

describe('intentOf', () => {
  it('pair wants its third via pon', () => {
    expect(intentOf([p(5), p(5)])).toEqual({ complete: false, wants: [p(5)], call: 'pon' });
  });
  it('ryanmen wants both sides via chi', () => {
    expect(intentOf([m(5), m(4)])).toEqual({ complete: false, wants: [m(3), m(6)], call: 'chi' });
  });
  it('penchan and kanchan', () => {
    expect(intentOf([m(1), m(2)]).wants).toEqual([m(3)]);
    expect(intentOf([m(8), m(9)]).wants).toEqual([m(7)]);
    expect(intentOf([p(3), p(5)]).wants).toEqual([p(4)]);
  });
  it('no runs across suits or with honors', () => {
    expect(intentOf([m(9), p(1)]).wants).toEqual([]);
    expect(intentOf([27, 28]).wants).toEqual([]);
    expect(intentOf([31, 31]).call).toBe('pon');
  });
  it('complete sets', () => {
    expect(isSet([m(3), m(1), m(2)])).toBe(true);
    expect(isSet([m(8), m(9), p(1)])).toBe(false);
    expect(intentOf([27, 27, 27]).complete).toBe(true);
  });
});

describe('odds', () => {
  it('hitChance is hypergeometric', () => {
    expect(hitChance(100, 0, 10)).toBe(0);
    expect(hitChance(10, 1, 10)).toBe(1);
    // 1 good in 4, draw 1 -> 25%
    expect(hitChance(4, 1, 1)).toBeCloseTo(0.25);
    // 2 good in 4, draw 2 -> 1 - (2/4 * 1/3) = 5/6
    expect(hitChance(4, 2, 2)).toBeCloseTo(5 / 6);
  });
  it('drawsLeft follows turn order', () => {
    const v = { you: 0, turn: 0, wallRemaining: 8 } as PlayerView;
    // I just drew; next draws go 1,2,3,0,1,2,3,0 -> I get 2
    expect(drawsLeft(v)).toBe(2);
    expect(drawsLeft({ ...v, wallRemaining: 3 })).toBe(0);
    expect(drawsLeft({ ...v, turn: 3, wallRemaining: 1 })).toBe(1);
  });
});

function viewWith(hand: number[], extra: Partial<PlayerView> = {}): PlayerView {
  return {
    you: 0, phase: 'playing', roundWind: 27, kyoku: 1, honba: 0, riichiSticks: 0, dealer: 0,
    turn: 1, sub: 'action', doraIndicators: [p(4)], wallRemaining: 40, legal: [],
    seats: [0, 1, 2, 3].map((seat) => ({
      seat, name: '', score: 25000, handCount: 13, riichi: false, melds: [],
      discards: seat === 2 ? [{ kind: p(5), red: false, tsumogiri: false, riichi: false }] : [],
      ...(seat === 0 ? { hand: hand.map((kind, id) => ({ kind, red: false, id })) } : {}),
    })),
    ...extra,
  } as PlayerView;
}

describe('liveInfo', () => {
  it('counts mine, discarded, indicators', () => {
    const v = viewWith([p(5), p(5), p(4)]);
    const [l5, l4] = liveInfo(v, [p(5), p(4)]);
    expect(l5).toMatchObject({ mine: 2, discarded: 1, left: 1 });
    expect(l4).toMatchObject({ mine: 1, other: 1, left: 2 });
    expect(l5!.drawOdds).toBeGreaterThan(0);
    expect(l5!.drawOdds).toBeLessThan(l4!.drawOdds);
  });
});

describe('tap editing', () => {
  beforeEach(() => { groups.set([]); activeGroup.set(null); });
  it('tap starts a group, more taps toggle, close dissolves singles', () => {
    tapTile(3);
    const id = get(activeGroup)!;
    tapTile(7);
    expect(get(groups)[0]!.tiles).toEqual([3, 7]);
    tapTile(7);
    expect(get(groups)[0]!.tiles).toEqual([3]);
    closeGroup();
    expect(get(groups)).toEqual([]);
    expect(id).toBeGreaterThan(0);
  });
  it('a tile moves between groups, never in two', () => {
    tapTile(1); tapTile(2); closeGroup();
    tapTile(5); tapTile(2);
    const gs = get(groups);
    expect(gs.find((g) => g.tiles.includes(1))!.tiles).toEqual([1]);
    expect(gs.find((g) => g.tiles.includes(5))!.tiles).toEqual([5, 2]);
  });
  it('tapping a grouped tile with nothing open opens its group', () => {
    tapTile(1); tapTile(2); closeGroup();
    tapTile(2);
    expect(get(activeGroup)).toBe(get(groups)[0]!.id);
    expect(get(groups)[0]!.tiles).toEqual([1, 2]);
  });
});

describe('arrange / sync / armed', () => {
  beforeEach(() => { groups.set([]); activeGroup.set(null); });
  it('pulls group members together at the first member', () => {
    const tiles = [0, 1, 2, 3, 4].map((id) => ({ id, kind: id, red: false }));
    const out = arrange(tiles, [{ id: 1, color: '', tiles: [4, 1], armed: false }]);
    expect(out.map((t) => t.id)).toEqual([0, 1, 4, 2, 3]);
  });
  it('a drawn tile joins the group it completes', () => {
    // hand ids: 0=5p 1=5p 2=1m, drawn id 3 = 5p
    tapTile(0); tapTile(1); closeGroup();
    const v = viewWith([p(5), p(5), m(1), p(5)]);
    v.seats[0]!.drawnId = 3;
    syncGroups(v);
    expect(get(groups)[0]!.tiles).toEqual([0, 1, 3]);
  });
  it('armed pair pons a matching discard; chi only with exact tiles', () => {
    tapTile(0); tapTile(1); closeGroup();
    const g = get(groups)[0]!;
    const claim = (kind: number, legal: any[]) => viewWith([p(5), p(5), m(4), m(5)], {
      sub: 'claim', claim: { tile: { kind, red: false, id: 99 }, from: 3, kinds: ['pon'] }, legal,
    });
    const v = claim(p(5), [{ type: 'pon', seat: 0 }, { type: 'pass', seat: 0 }]);
    expect(armedClaim(v)).toBeUndefined(); // not armed yet
    toggleArmed(g.id);
    expect(armedClaim(v)).toEqual({ type: 'pon', seat: 0 });
    // chi group 4m-5m armed
    tapTile(2); tapTile(3); closeGroup();
    const cg = get(groups).find((x) => x.tiles.includes(2))!;
    toggleArmed(cg.id);
    const v2 = claim(m(6), [{ type: 'chi', seat: 0, tiles: [m(4), m(5)] }, { type: 'pass', seat: 0 }]);
    expect(armedClaim(v2)).toEqual({ type: 'chi', seat: 0, tiles: [m(4), m(5)] });
    const v3 = claim(m(6), [{ type: 'chi', seat: 0, tiles: [m(5), m(7)] }]);
    expect(armedClaim(v3)).toBeUndefined();
  });
});
