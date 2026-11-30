import { describe, it, expect } from 'vitest';
import { chooseBotAction } from './bot.js';
import { parseHand } from './tiles.js';
import type { Action, PlayerView, Discard } from './game/types.js';

const kinds = (s: string): number[] => [...parseHand(s).tiles].sort((a, b) => a - b);
const disc = (s: string): Discard[] => kinds(s).map((kind: number) => ({ kind, red: false, tsumogiri: false, riichi: false }));

/** seat 0 to act with `hand` (14 tiles); opponents' discards / riichi as given */
function view(hand: string, opts: { opp?: { discards?: string; riichi?: boolean }[]; claim?: number; riichiOk?: boolean } = {}): PlayerView {
  const tiles = kinds(hand).map((kind: number, id: number) => ({ kind, red: false, id }));
  const claim = opts.claim;
  const legal: Action[] =
    claim != null
      ? [{ type: 'pon', seat: 0 }, { type: 'pass', seat: 0 }]
      : tiles.map((t) => ({ type: 'discard', seat: 0, tileId: t.id, ...(opts.riichiOk ? { riichi: true } : {}) }));
  return {
    you: 0, phase: 'playing', roundWind: 27, kyoku: 1, honba: 0, riichiSticks: 0, dealer: 1,
    turn: claim != null ? 2 : 0, sub: claim != null ? 'claim' : 'action', doraIndicators: [0], wallRemaining: 50,
    legal,
    ...(claim != null ? { claim: { tile: { kind: claim, red: false, id: 200 }, from: 2, kinds: ['pon'] } } : {}),
    seats: [0, 1, 2, 3].map((seat) => ({
      seat, name: '', score: 25000, handCount: 13, melds: [],
      discards: seat ? disc(opts.opp?.[seat - 1]?.discards ?? '') : [],
      riichi: !!opts.opp?.[seat - 1]?.riichi,
      ...(seat === 0 ? { hand: tiles } : {}),
    })),
  } as PlayerView;
}

const discardKind = (v: PlayerView, a: Action | null) =>
  a?.type === 'discard' ? v.seats[0]!.hand!.find((t) => t.id === a.tileId)!.kind : null;

describe('bot', () => {
  it('throws away the isolated honor, not a connected shape', () => {
    const v = view('123m456p78s223s55m6z');
    expect(discardKind(v, chooseBotAction(v))).toBe(32);
  });

  it('declares riichi on a closed tenpai', () => {
    const v = view('123m456p789s2233s9m', { riichiOk: true }); // drop 9m -> 22s/33s shanpon
    const a = chooseBotAction(v);
    expect(discardKind(v, a)).toBe(8);
    expect(a).toMatchObject({ riichi: true });
  });

  it('folds to a riichi when far from tenpai, playing genbutsu', () => {
    const v = view('159m159p159s12345z', { opp: [{ discards: '5m9p', riichi: true }] });
    expect([4, 17]).toContain(discardKind(v, chooseBotAction(v)));
  });

  it('pons a dragon pair but not a yakuless pair in a closed hand', () => {
    const dragon = view('123m456p78s119m77z', { claim: 33 });
    expect(chooseBotAction(dragon)?.type).toBe('pon');
    const plainPair = view('123m456p78s5599m1z', { claim: 8 });
    expect(chooseBotAction(plainPair)?.type).toBe('pass');
  });

  it('always takes a win', () => {
    const v = view('123m456p789s2233s9m');
    v.legal = [{ type: 'tsumo', seat: 0 }, ...v.legal];
    expect(chooseBotAction(v)?.type).toBe('tsumo');
  });

  it('keeps a lone red five over a plain five when the rest ties', () => {
    const v = view('234s456s678s11z5m5p');
    v.seats[0]!.hand!.find((t) => t.kind === 4)!.red = true;
    expect(discardKind(v, chooseBotAction(v))).toBe(13);
  });

  it('stays dama on a furiten wait', () => {
    const v = view('123m456p789s11z23s9m', { riichiOk: true });
    v.seats[0]!.discards = disc('1s4s');
    const a = chooseBotAction(v);
    expect(discardKind(v, a)).toBe(8);
    expect(a).not.toMatchObject({ riichi: true });
  });

  it("treats a riichi tile still open for claims as a riichi", () => {
    const v = view('123m456p78s119m77z', { claim: 33, opp: [{}, {}, { discards: '1z' }] });
    v.seats[3]!.discards[0]!.riichi = true;
    v.claim!.from = 3;
    expect(chooseBotAction(v)?.type).toBe('pass');
  });

  it("won't kakan when the 4th tile is holding a run together", () => {
    const v = view('2347m456p33s67s');
    v.seats[0]!.melds = [{ type: 'pon', tiles: [13, 13, 13], low: 13, from: 2, takenKind: 13 }];
    v.legal = [{ type: 'kakan', seat: 0, kind: 13 }, ...v.legal];
    expect(chooseBotAction(v)?.type).toBe('discard');
  });
});
