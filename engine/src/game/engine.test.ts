import { describe, it, expect } from 'vitest';
import { GameEngine } from '../index.js';
import type { Action } from './types.js';

/** Drive a full match to completion: tsumogiri discards, take any win greedily. */
function autoPlay(seed: string, rules = {}): GameEngine {
  const eng = GameEngine.newGame(seed, rules);
  let guard = 0;
  while (eng.getState().phase !== 'game_end') {
    if (++guard > 50000) throw new Error('loop guard tripped');
    if (eng.getState().phase === 'hand_end') {
      eng.advanceHand();
      continue;
    }
    const h = eng.getState().hand;
    if (h.sub === 'action') {
      const seat = h.turn;
      const legal = eng.legalActions(seat);
      const tsumo = legal.find((a) => a.type === 'tsumo');
      if (tsumo) {
        eng.apply(tsumo);
        continue;
      }
      // tsumogiri: discard the drawn tile (never riichi, never call-kan)
      const disc = legal.find(
        (a): a is Extract<Action, { type: 'discard' }> =>
          a.type === 'discard' && a.tileId === h.drawn?.id,
      ) ?? legal.find((a): a is Extract<Action, { type: 'discard' }> => a.type === 'discard');
      if (!disc) throw new Error('no discard available');
      eng.apply({ type: 'discard', seat: disc.seat, tileId: disc.tileId });
    } else {
      // claim phase: take ron if offered, otherwise pass
      const claims = h.claims!;
      for (const [seat, kinds] of claims.eligible) {
        if (claims.responses.has(seat)) continue;
        if (kinds.includes('ron')) eng.apply({ type: 'ron', seat });
        else eng.apply({ type: 'pass', seat });
        if (eng.getState().phase !== 'playing') break;
        if (eng.getState().hand.sub !== 'claim') break;
      }
    }
  }
  return eng;
}

/** Aggressive driver: take wins/kyuushu/kans/riichi and every call, to exercise
 *  calls, rinshan, chankan, riichi and the abortive-draw paths. */
function autoPlayAggressive(seed: string): GameEngine {
  const eng = GameEngine.newGame(seed);
  let guard = 0;
  while (eng.getState().phase !== 'game_end') {
    if (++guard > 100000) throw new Error('loop guard');
    if (eng.getState().phase === 'hand_end') {
      eng.advanceHand();
      continue;
    }
    const h = eng.getState().hand;
    if (h.sub === 'action') {
      const legal = eng.legalActions(h.turn);
      const pick =
        legal.find((a) => a.type === 'tsumo') ??
        legal.find((a) => a.type === 'kyuushu') ??
        legal.find((a) => a.type === 'ankan') ??
        legal.find((a) => a.type === 'kakan') ??
        legal.find((a) => a.type === 'discard' && a.riichi) ??
        legal.find((a) => a.type === 'discard');
      eng.apply(pick!);
    } else {
      for (const seat of h.claims!.eligible.keys()) {
        if (h.claims!.responses.has(seat)) continue;
        const legal = eng.legalActions(seat);
        const pick =
          legal.find((a) => a.type === 'ron') ??
          legal.find((a) => a.type === 'daiminkan') ??
          legal.find((a) => a.type === 'pon') ??
          legal.find((a) => a.type === 'chi') ??
          legal.find((a) => a.type === 'pass')!;
        eng.apply(pick);
        if (eng.getState().phase !== 'playing' || eng.getState().hand.sub !== 'claim') break;
      }
    }
  }
  return eng;
}

const total = (scores: number[], sticks: number) =>
  scores.reduce((a, b) => a + b, 0) + sticks * 1000;

describe('game engine — full match flow', () => {
  it('sets up the opening hand correctly', () => {
    const eng = GameEngine.newGame('seed-open');
    const s = eng.getState();
    expect(s.phase).toBe('playing');
    expect(s.dealer).toBe(0);
    expect(s.hand.turn).toBe(0);
    // dealer has drawn: 14 tiles, others 13
    expect(s.hand.hands[0]!.length).toBe(14);
    expect(s.hand.hands[1]!.length).toBe(13);
    expect(eng.wallRemaining()).toBe(70 - 1); // dealer's first draw taken
    const legal = eng.legalActions(0);
    expect(legal.some((a) => a.type === 'discard')).toBe(true);
    expect(eng.legalActions(1)).toEqual([]); // not their turn
  });

  it('plays many full matches to game_end without breaking invariants', () => {
    for (let i = 0; i < 12; i++) {
      const eng = autoPlay(`match-${i}`);
      const s = eng.getState();
      expect(s.phase).toBe('game_end');
      expect(s.standings).toBeDefined();
      // points are conserved: scores + outstanding sticks always total 100000
      expect(total(s.scores, s.riichiSticks)).toBe(100000);
      expect(s.riichiSticks).toBe(0); // consumed/awarded by game end
      const st = s.standings!;
      expect(st.map((x) => x.placement)).toEqual([1, 2, 3, 4]);
      // standings sorted by score descending
      for (let p = 1; p < 4; p++) expect(st[p - 1]!.score).toBeGreaterThanOrEqual(st[p]!.score);
      // every seat represented exactly once
      expect(new Set(st.map((x) => x.seat)).size).toBe(4);
      // final points (uma + oka) are zero-sum
      expect(Math.round(st.reduce((a, x) => a + x.finalPoints, 0))).toBe(0);
    }
  });

  it('respects conservation mid-game at every hand boundary', () => {
    const eng = GameEngine.newGame('mid-check');
    let guard = 0;
    while (eng.getState().phase !== 'game_end') {
      if (++guard > 50000) throw new Error('guard');
      const s = eng.getState();
      expect(total(s.scores, s.riichiSticks)).toBe(100000);
      if (s.phase === 'hand_end') {
        eng.advanceHand();
        continue;
      }
      const h = s.hand;
      if (h.sub === 'action') {
        const legal = eng.legalActions(h.turn);
        const tsumo = legal.find((a) => a.type === 'tsumo');
        if (tsumo) eng.apply(tsumo);
        else {
          const d = legal.find((a) => a.type === 'discard')!;
          eng.apply(d);
        }
      } else {
        for (const [seat, kinds] of h.claims!.eligible) {
          if (h.claims!.responses.has(seat)) continue;
          eng.apply(kinds.includes('ron') ? { type: 'ron', seat } : { type: 'pass', seat });
          if (eng.getState().phase !== 'playing' || eng.getState().hand.sub !== 'claim') break;
        }
      }
    }
    expect(total(eng.getState().scores, 0)).toBe(100000);
  });

  it('survives aggressive play (calls, kans, riichi, kyuushu, aborts) with conservation', () => {
    for (let i = 0; i < 20; i++) {
      const eng = autoPlayAggressive(`aggro-${i}`);
      const s = eng.getState();
      expect(s.phase).toBe('game_end');
      expect(total(s.scores, s.riichiSticks)).toBe(100000);
      expect(s.standings!.map((x) => x.placement)).toEqual([1, 2, 3, 4]);
    }
  });

  it('supports tonpuusen (East-only) length', () => {
    const eng = autoPlay('tonpuu-1', { length: 'tonpuusen' });
    expect(eng.getState().phase).toBe('game_end');
    expect(total(eng.getState().scores, 0)).toBe(100000);
  });
});
