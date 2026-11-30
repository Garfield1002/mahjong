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
