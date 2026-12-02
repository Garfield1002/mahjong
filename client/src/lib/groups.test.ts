import { describe, it, expect, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import {
  intentOf, isSet, hitChance, drawsLeft, liveInfo, arrange,
  groups, activeGroup, tapTile, closeGroup, syncGroups, armedClaim, toggleArmed,
  worthOf, packRows, holdTile, liveAny, drawImpact, setCoachGroups, keeps,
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
  it('liveAny sums copies and beats either side alone', () => {
    const v = viewWith([p(5), p(5), p(4)]);
    const any = liveAny(v, [p(5), p(4)]);
    const [l5, l4] = liveInfo(v, [p(5), p(4)]);
    expect(any.left).toBe(3);
    expect(any.odds).toBeGreaterThan(Math.max(l5!.drawOdds, l4!.drawOdds));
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

describe('drawImpact (premove cancel)', () => {
  it('same kind: pair, or triplet with a copy in hand', () => {
    expect(drawImpact(p(5), p(5), [m(1)])).toBe('pair');
    expect(drawImpact(p(5), p(5), [p(5)])).toBe('triplet');
    expect(drawImpact(31, 31, [])).toBe('pair');
  });
  it('run whenever the two could share a run (1 or 2 apart), held third or not', () => {
    expect(drawImpact(m(4), m(5), [])).toBe('run');
    expect(drawImpact(m(4), m(6), [])).toBe('run');
    expect(drawImpact(m(9), m(8), [])).toBe('run');
    expect(drawImpact(m(1), m(3), [])).toBe('run');
    expect(drawImpact(m(4), m(7), [m(5), m(6)])).toBeUndefined(); // 3 apart
  });
  it('no runs across suits or with honors', () => {
    expect(drawImpact(m(9), p(1), [])).toBeUndefined(); // adjacent ids, different suits
    expect(drawImpact(m(8), p(1), [])).toBeUndefined();
    expect(drawImpact(27, 28, [])).toBeUndefined();
    expect(drawImpact(31, 33, [])).toBeUndefined();
  });
});

describe('worthOf (fu)', () => {
  const E = 27, S = 28, haku = 31;
  it('triplets: 4 simples, 8 terminals/honors; yakuhai flagged', () => {
    expect(worthOf([p(5), p(5), p(5)], E, E)).toEqual({ label: 'triplet', fu: 4, yakuhai: false });
    expect(worthOf([m(9), m(9), m(9)], E, E)!.fu).toBe(8);
    expect(worthOf([haku, haku, haku], E, E)).toEqual({ label: 'triplet', fu: 8, yakuhai: true });
    expect(worthOf([S, S, S], E, E)!.yakuhai).toBe(false); // guest wind
  });
  it('runs are 0, quads as kan 16/32', () => {
    expect(worthOf([m(3), m(2), m(4)], E, E)!.fu).toBe(0);
    expect(worthOf([E, E, E, E], S, S)!.fu).toBe(32);
    expect(worthOf([p(2), p(2), p(2), p(2)], E, E)!.fu).toBe(16);
  });
  it('value pairs add 2 per value, double wind 4', () => {
    expect(worthOf([haku, haku], E, E)!.fu).toBe(2);
    expect(worthOf([E, E], E, E)!.fu).toBe(4);
    expect(worthOf([S, S], E, E)).toBeUndefined();
    expect(worthOf([p(5), p(5)], E, E)).toBeUndefined();
  });
});

describe('packRows', () => {
  const T = (n: number) => Array.from({ length: n }, (_, id) => ({ id }));
  const g = (id: number, tiles: number[]) => ({ id, color: '', tiles, armed: false });
  const ids = (rows: { id: number }[][]) => rows.map((r) => r.map((t) => t.id));
  it('no groups: plain rows of cap, drawn last', () => {
    expect(ids(packRows(T(13), [], 7, { id: 99 }))).toEqual([[0, 1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11, 12, 99]]);
  });
  it('a group that would straddle moves down; loose tiles fill the gap', () => {
    // group 5,6,7 starts at col 5: doesn't fit -> 8,9 fill row 1
    const rows = packRows(T(13), [g(1, [5, 6, 7])], 7, { id: 99 });
    expect(ids(rows)).toEqual([[0, 1, 2, 3, 4, 8, 9], [5, 6, 7, 10, 11, 12, 99]]);
  });
  it('never splits a group, even with several', () => {
    const rows = packRows(T(13), [g(1, [4, 5, 6]), g(2, [7, 8]), g(3, [10, 11, 12])], 7);
    for (const r of rows) expect(r.length).toBeLessThanOrEqual(7);
    const rowOf = (id: number) => rows.findIndex((r) => r.some((t) => t.id === id));
    expect(new Set([4, 5, 6].map(rowOf)).size).toBe(1);
    expect(new Set([10, 11, 12].map(rowOf)).size).toBe(1);
    expect(rows.flat().length).toBe(13);
  });
  it('puts the drawn tile in an earlier row with room instead of a 3rd row', () => {
    // groups 0-1 (2), 2-4 (3), 5-7 (3), 8-10 (3), 11-12 (2): row 1 = 2+3 (+room), row 2 = 3+3
    const rows = packRows(T(13), [g(1, [0, 1]), g(2, [2, 3, 4]), g(3, [5, 6, 7]), g(4, [8, 9, 10]), g(5, [11, 12])], 7, { id: 99 });
    expect(rows.length).toBe(2);
    expect(rows.flat().length).toBe(14);
  });
  it('never uses a 3rd row for 14 tiles: groups wrap if they must', () => {
    // four groups of 3 + a pair can't fill two rows of 7 without a split
    const gs = [g(1, [0, 1, 2]), g(2, [3, 4, 5]), g(3, [6, 7, 8]), g(4, [9, 10, 11]), g(5, [12, 13])];
    const rows = packRows(T(14), gs, 7);
    expect(rows.length).toBe(2);
    expect(rows.every((r) => r.length <= 7)).toBe(true);
  });
});

describe('holdTile', () => {
  beforeEach(() => { groups.set([]); activeGroup.set(null); });
  it('long-press starts a group, or opens an existing one', () => {
    holdTile(3);
    expect(get(groups)[0]!.tiles).toEqual([3]);
    tapTile(4);
    holdTile(9); // switches to a new group; the old one (2 tiles) stays
    expect(get(groups).map((x) => x.tiles)).toEqual([[3, 4], [9]]);
    holdTile(4);
    expect(get(activeGroup)).toBe(get(groups)[0]!.id);
    expect(get(groups).length).toBe(1); // the lone [9] dissolved on switching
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
  it('a new hand starts with no groups, though its tile ids are the same numbers', () => {
    syncGroups(viewWith([p(5), p(5), m(1)]));
    tapTile(0); tapTile(1); closeGroup();
    syncGroups(viewWith([p(5), p(5), m(1)]));
    expect(get(groups).length).toBe(1);
    syncGroups(viewWith([m(6), m(6), m(1)], { kyoku: 2 }));
    expect(get(groups)).toEqual([]);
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
  it('an armed group holding the red five calls with it (and a plain group keeps it)', () => {
    // hand ids: 0 = red 5p, 1 = 5p, 2 = 5p; group [red, 5p] armed
    tapTile(0); tapTile(1); closeGroup();
    toggleArmed(get(groups)[0]!.id);
    const v = viewWith([p(5), p(5), p(5)], {
      sub: 'claim', claim: { tile: { kind: p(5), red: false, id: 99 }, from: 3, kinds: ['pon'] },
      legal: [{ type: 'pon', seat: 0 }, { type: 'pon', seat: 0, red: true }, { type: 'pass', seat: 0 }],
    });
    v.seats[0]!.hand![0]!.red = true;
    expect(armedClaim(v)).toEqual({ type: 'pon', seat: 0, red: true });
    groups.set([]);
    tapTile(1); tapTile(2); closeGroup();
    toggleArmed(get(groups)[0]!.id);
    expect(armedClaim(v)).toEqual({ type: 'pon', seat: 0 });
  });
});

describe('the coach’s groups', () => {
  const tiles = [m(2), m(3), m(4), p(5), p(5), m(9)].map((kind, id) => ({ kind, red: false, id }));
  beforeEach(() => {
    groups.set([]);
    activeGroup.set(null);
  });
  it('are a reading, not a lock: their tiles can still be thrown', () => {
    setCoachGroups([[m(2), m(3), m(4)], [p(5), p(5)]], tiles);
    expect(get(groups).map((g) => g.tiles)).toEqual([[0, 1, 2], [3, 4]]);
    expect(keeps(0)).toBe(false);
  });
  it('yours stay when the coach regroups, and an edited one becomes yours', () => {
    tapTile(5);
    tapTile(0);
    closeGroup();
    setCoachGroups([[p(5), p(5)]], tiles.filter((t) => t.id !== 5 && t.id !== 0));
    expect(keeps(0)).toBe(true);
    const coachG = get(groups).find((g) => g.coach)!;
    tapTile(coachG.tiles[0]!); // open it
    tapTile(2); // and add a tile: now it's yours
    expect(get(groups).find((g) => g.id === coachG.id)?.coach).toBe(false);
    setCoachGroups([], []);
    expect(get(groups).length).toBe(2);
  });
});
