// Tenhou-rule edge cases, each set up by rigging hands and the wall of a real
// GameEngine. Started from the engine review (2026-11-30); every rule fixed
// gets a case here.
import { describe, it, expect } from 'vitest';
import { GameEngine, scoreHand, parseHand, type Action } from '../index.js';

let nextId = 1000;
const T = (str: string) => parseHand(str).tiles.map((k) => ({ id: nextId++, kind: k, red: false }));

/** give each seat a hand (dealer's last tile is its draw) and stack the next draws */
function rig(eng: any, hands: string[], draws: string[] = []): void {
  const h = eng.state.hand;
  h.hands = hands.map(T);
  for (const x of h.hands) x.sort((a: any, b: any) => a.kind - b.kind);
  const d = h.hands[eng.state.dealer];
  h.drawn = d[d.length - 1];
  const ds = draws.flatMap((s) => T(s));
  ds.forEach((t, i) => (eng.wall.tiles[eng.wall.drawPos + i] = t));
}
const step = (eng: any, a: Action) => eng.apply(a);
/** pass every claim, tsumogiri everyone else, until it's `seat`'s turn */
function cycleTo(eng: any, seat: number): void {
  for (let i = 0; i < 20; i++) {
    const h = eng.state.hand;
    if (eng.state.phase !== 'playing') return;
    if (h.sub === 'claim') {
      for (const s of eng.pendingClaimants()) step(eng, { type: 'pass', seat: s });
      continue;
    }
    if (h.turn === seat) return;
    step(eng, { type: 'discard', seat: h.turn, tileId: h.drawn.id });
  }
}
const yakuOf = (events: any[]) => events.find((e) => e.type === 'hand_end').result.wins[0].score.yaku.map((y: any) => y.name) as string[];
const JUNK = '2468m2468p2468s1s';

describe('first-draw yakuman', () => {
  it('no Tenhou when the dealer wins on a later draw', () => {
    const e: any = GameEngine.newGame('t1');
    rig(e, ['123m456m789m123p5p1z', JUNK, JUNK, JUNK], ['9s', '9s', '9s', '5p']);
    step(e, { type: 'discard', seat: 0, tileId: e.state.hand.drawn.id });
    cycleTo(e, 0);
    expect(e.legalActions(0).some((a: any) => a.type === 'tsumo')).toBe(true);
    expect(yakuOf(step(e, { type: 'tsumo', seat: 0 }))).not.toContain('Tenhou');
  });

  it('no Chiihou when a non-dealer wins on their second draw', () => {
    const e: any = GameEngine.newGame('t2');
    rig(e, ['2468m2468p2468s1s9s', '123m456m789m123p5p', JUNK, JUNK], ['1z', '9s', '9s', '9s', '5p']);
    cycleTo(e, 1);
    step(e, { type: 'discard', seat: 1, tileId: e.state.hand.drawn.id });
    cycleTo(e, 1);
    expect(e.legalActions(1).some((a: any) => a.type === 'tsumo')).toBe(true);
    expect(yakuOf(step(e, { type: 'tsumo', seat: 1 }))).not.toContain('Chiihou');
  });

  it('Tenhou on the dealer\'s very first draw still scores', () => {
    const e: any = GameEngine.newGame('t1b');
    rig(e, ['123m456m789m123p55p', JUNK, JUNK, JUNK]);
    expect(yakuOf(step(e, { type: 'tsumo', seat: 0 }))).toContain('Tenhou');
  });
});

describe('last tile', () => {
  it('a kan replacement draw from the last tile is rinshan, not haitei', () => {
    const e: any = GameEngine.newGame('t6');
    rig(e, ['111m456m789m123p5p1m', JUNK, JUNK, JUNK]);
    e.wall.drawPos = e.wall.liveEnd - 1;
    e.wall.deadWall[0] = { id: 7777, kind: parseHand('5p').tiles[0], red: false };
    step(e, { type: 'ankan', seat: 0, kind: 0 });
    const y = yakuOf(step(e, { type: 'tsumo', seat: 0 }));
    expect(y).toContain('Rinshan kaihou');
    expect(y).not.toContain('Haitei');
  });
});

describe('seven pairs', () => {
  it('seven honor pairs is tsuuiisou (yakuman)', () => {
    const p = parseHand('11223344556677z');
    const r = scoreHand({ concealed: p.counts, melds: [], winTile: 33, winType: 'tsumo', roundWind: 27, seatWind: 28, doraIndicators: [0] } as any);
    expect(r.yakuman).toBeGreaterThanOrEqual(1);
    expect(r.yaku.map((y) => y.name)).toContain('Tsuuiisou');
  });
});

describe('end of the match (Tenhou)', () => {
  /** finish a hand at `wind`/`kyoku` with the given scores and result, then advance */
  function afterHand(wind: number, kyoku: number, dealer: number, scores: number[], result: any) {
    const e: any = GameEngine.newGame('end');
    Object.assign(e.state, { roundWind: wind, kyoku, dealer, scores, phase: 'hand_end' });
    e.state.lastResult = { deltas: [0, 0, 0, 0], wins: [], ...result };
    e.advanceHand();
    return e.state;
  }
  const draw = (tenpai: number[], renchan: boolean) => ({ type: 'draw', tenpai, renchan });

  it('South 4 with nobody at 30 000 goes on into West', () => {
    const s = afterHand(28, 4, 3, [26000, 25000, 25000, 24000], draw([], false));
    expect(s.phase).toBe('playing');
    expect(s.roundWind).toBe(29);
  });
  it('South 4 ends when someone has 30 000', () => {
    expect(afterHand(28, 4, 3, [31000, 25000, 20000, 24000], draw([], false)).phase).toBe('game_end');
  });
  it('West is sudden death: the first hand someone reaches 30 000 ends it', () => {
    expect(afterHand(29, 1, 0, [26000, 31000, 20000, 23000], draw([], false)).phase).toBe('game_end');
    expect(afterHand(29, 1, 0, [26000, 29000, 20000, 25000], draw([], false)).phase).toBe('playing');
  });
  it('West 4 ends the match even with nobody at 30 000', () => {
    expect(afterHand(29, 4, 3, [26000, 29000, 20000, 25000], draw([], false)).phase).toBe('game_end');
  });
  it('tenpai-yame: the all-last dealer, tenpai and first, stops', () => {
    expect(afterHand(28, 4, 3, [20000, 25000, 20000, 35000], draw([3], true)).phase).toBe('game_end');
  });
  it('agari-yame needs the dealer outright first (a tie goes to the earlier seat)', () => {
    expect(afterHand(28, 4, 3, [35000, 25000, 5000, 35000], { type: 'win', renchan: true }).phase).toBe('playing');
    expect(afterHand(28, 4, 3, [34000, 25000, 5000, 36000], { type: 'win', renchan: true }).phase).toBe('game_end');
  });
});

describe('calls and kans', () => {
  it('nobody can call the last discard of the hand (only ron)', () => {
    const e: any = GameEngine.newGame('t3');
    rig(e, ['111z222z333z444z55z', '46m1p4p7p1s4s7s2z5z6z7z9m', '1m4m7m1p4p7p1s4s7s9p9s9m3z', '1m4m7m1p4p7p1s4s7s9p9s9m3z']);
    const h = e.state.hand;
    h.hands[0][0] = { id: 5555, kind: 4, red: false };
    e.wall.drawPos = e.wall.liveEnd; // that was the last live tile
    step(e, { type: 'discard', seat: 0, tileId: 5555 });
    expect(e.legalActions(1).map((a: any) => a.type)).not.toContain('chi');
  });

  it('no kan right after a pon: the caller discards first', () => {
    const e: any = GameEngine.newGame('t7');
    rig(e, ['123m456m789m123p5p5z', '5z5z7z7z7z7z1s2s3s4s6s8s9s', JUNK, JUNK]);
    const h = e.state.hand;
    const haku = h.hands[0].find((t: any) => t.kind === 31);
    h.drawn = haku;
    step(e, { type: 'discard', seat: 0, tileId: haku.id });
    for (const s of e.pendingClaimants()) step(e, s === 1 ? { type: 'pon', seat: 1 } : { type: 'pass', seat: s });
    expect(e.state.hand.melds[1]).toHaveLength(1);
    const types = e.legalActions(1).map((a: any) => a.type);
    expect(types).toContain('discard');
    expect(types).not.toContain('ankan');
  });

  it('in riichi, an ankan of the drawn tile is allowed only if the waits stay the same', () => {
    const ok: any = GameEngine.newGame('t4');
    rig(ok, ['111m456m789m123p5p', JUNK, JUNK, JUNK].map((x, i) => (i === 0 ? x + '1m' : x)));
    ok.state.hand.riichi[0] = true;
    ok.state.hand.drawn = ok.state.hand.hands[0].filter((t: any) => t.kind === 0)[3];
    expect(ok.legalActions(0).some((a: any) => a.type === 'ankan' && a.kind === 0)).toBe(true);
    // 111m23m: waits 1m/4m — a kan of 1m would leave only 4m: not allowed
    const no: any = GameEngine.newGame('t4b');
    rig(no, ['111m23m456p789p55s1m', JUNK, JUNK, JUNK]);
    no.state.hand.riichi[0] = true;
    no.state.hand.drawn = no.state.hand.hands[0].filter((t: any) => t.kind === 0)[3];
    expect(no.legalActions(0).some((a: any) => a.type === 'ankan')).toBe(false);
  });

  it('a complete kokushi can rob a closed kan', () => {
    const e: any = GameEngine.newGame('t5');
    rig(e, ['111z456m789m123p5p1z', '19m19p19s2z3z4z5z6z7z9m', JUNK, '2468m2468p2468s3s']);
    step(e, { type: 'ankan', seat: 0, kind: 27 });
    expect(e.state.hand.sub).toBe('claim');
    expect(e.pendingClaimants()).toContain(1);
    const ev = step(e, { type: 'ron', seat: 1 });
    const win = ev.find((x: any) => x.type === 'hand_end').result.wins[0];
    expect(win.seat).toBe(1);
    expect(win.score.yakuman).toBeGreaterThanOrEqual(1);
  });
});

describe('exhaustive draw', () => {
  it('nagashi mangan: all-terminal/honor discards, none called, is paid as a mangan tsumo', () => {
    const e: any = GameEngine.newGame('naga');
    const d = (kinds: number[]) => kinds.map((kind) => ({ kind, red: false, tsumogiri: true, riichi: false }));
    const h = e.state.hand;
    h.discards = [d([4, 5, 13]), d([0, 8, 27, 33, 9, 17]), d([4, 13, 22]), d([5, 14, 23])];
    rig(e, [JUNK + '9s', JUNK, JUNK, JUNK]);
    h.discards = [d([4, 5, 13]), d([0, 8, 27, 33, 9, 17]), d([4, 13, 22]), d([5, 14, 23])];
    const ev = e.exhaustiveDraw();
    const r = ev.find((x: any) => x.type === 'hand_end').result;
    expect(r.nagashi).toEqual([1]);
    expect(r.deltas[1]).toBe(8000); // dealer pays 4000, the others 2000 each
    expect(r.deltas[0]).toBe(-4000);
  });
});

describe('pao (liability)', () => {
  /** seat 0 (dealer) holds three dragon pons, the third fed by seat 2 */
  function daisangen(seed: string) {
    const e: any = GameEngine.newGame(seed);
    rig(e, ['123m55p', '2468m2468p2468s1s', '2468m2468p2468s1s', '2468m2468p2468s1s']);
    const h = e.state.hand;
    h.melds[0] = [31, 32, 33].map((k) => ({ type: 'pon', tiles: [k, k, k], low: k, from: 2, takenKind: k }));
    h.pao = [2, null, null, null];
    return e;
  }

  it('tsumo: the liable seat pays the whole yakuman', () => {
    const e = daisangen('pao1');
    const ev = step(e, { type: 'tsumo', seat: 0 });
    const r = ev.find((x: any) => x.type === 'hand_end').result;
    expect(r.wins[0].score.yaku.map((y: any) => y.name)).toContain('Daisangen');
    expect(r.deltas).toEqual([48000, 0, -48000, 0]);
  });

  it('ron off someone else: they split it with the liable seat', () => {
    const e = daisangen('pao2');
    const h = e.state.hand;
    h.hands[0] = T('123m5p');
    h.drawn = null;
    h.turn = 1;
    h.hands[1] = T('5p2468m2468p2468s');
    h.drawn = h.hands[1][0];
    step(e, { type: 'discard', seat: 1, tileId: h.hands[1][0].id });
    let ev = step(e, { type: 'ron', seat: 0 });
    for (const s of e.pendingClaimants()) ev = step(e, { type: 'pass', seat: s }); // someone could chi it
    const r = ev.find((x: any) => x.type === 'hand_end').result;
    expect(r.deltas).toEqual([48000, -24000, -24000, 0]);
  });
});

describe('yakuman found by the reference-engine review', () => {
  const sc = (hand: string, win: number, extra: object = {}) => {
    const p = parseHand(hand);
    return scoreHand({ concealed: p.counts, melds: [], winTile: win, winType: 'tsumo', roundWind: 27, seatWind: 28, doraIndicators: [0], ...extra } as any);
  };
  it('ryuuiisou counts 8s as green (223344666888s + hatsu pair)', () => {
    const r = sc('223344666888s66z', 32);
    expect(r.yaku.map((y) => y.name)).toContain('Ryuuiisou');
    expect(r.yakuman).toBeGreaterThanOrEqual(1);
  });
  it('kokushi on the first draw is also tenhou', () => {
    const r = sc('19m19p19s12345677z', 33, { tenhou: true, seatWind: 27 });
    // all 13 singles before the draw: the 13-sided wait + tenhou (Tenhou: one
    // yakuman each, so two; with double yakuman on, three)
    expect(r.yaku.map((y) => y.name)).toEqual(expect.arrayContaining(['Kokushi musou juusan menmachi', 'Tenhou']));
    expect(r.yakuman).toBe(2);
    expect(sc('19m19p19s12345677z', 33, { tenhou: true, seatWind: 27, doubleYakuman: true }).yakuman).toBe(3);
  });
});

describe('reference-engine review: rules', () => {
  it('apply() refuses moves that were not offered', () => {
    const e: any = GameEngine.newGame('val');
    const turn = e.state.hand.turn;
    expect(() => e.apply({ type: 'pon', seat: turn })).toThrow(/not a legal move/);
    expect(() => e.apply({ type: 'discard', seat: (turn + 1) % 4, tileId: e.state.hand.hands[(turn + 1) % 4][0].id })).toThrow(/not a legal move/);
  });

  it("an open kan's new dora turns over only with the kan-caller's discard", () => {
    const e: any = GameEngine.newGame('kd');
    rig(e, ['123m456p789s5z1122z', '2468m2468p2468s5z', '5z5z5z1m4m7m1p4p7p1s4s7s9p', JUNK]);
    const h = e.state.hand;
    const haku = h.hands[0].find((t: any) => t.kind === 31);
    h.drawn = haku;
    step(e, { type: 'discard', seat: 0, tileId: haku.id });
    // seat 2 holds three haku: daiminkan
    for (const s of e.pendingClaimants()) step(e, s === 2 ? { type: 'daiminkan', seat: 2 } : { type: 'pass', seat: s });
    expect(e.state.hand.melds[2]).toHaveLength(1);
    expect(e.doraIndicatorsForLog()).toHaveLength(1); // still hidden after the rinshan draw
    const ev = step(e, { type: 'discard', seat: 2, tileId: e.state.hand.drawn.id });
    expect(ev.filter((x: any) => x.type === 'dora')).toHaveLength(1);
    expect(e.doraIndicatorsForLog()).toHaveLength(2);
  });

  it('pao: the liable seat also pays the honba', () => {
    const e: any = GameEngine.newGame('paoh');
    rig(e, ['123m55p', '2468m2468p2468s1s', '2468m2468p2468s1s', '2468m2468p2468s1s']);
    const h = e.state.hand;
    e.state.honba = 1;
    h.melds[0] = [31, 32, 33].map((k) => ({ type: 'pon', tiles: [k, k, k], low: k, from: 2, takenKind: k }));
    h.pao = [2, null, null, null];
    const r = step(e, { type: 'tsumo', seat: 0 }).find((x: any) => x.type === 'hand_end').result;
    expect(r.deltas).toEqual([48300, 0, -48300, 0]);
  });

  it('abortive draws keep their reason', () => {
    const e: any = GameEngine.newGame('ab');
    expect(e.abortResult('four winds').reason).toBe('four winds');
  });
});
