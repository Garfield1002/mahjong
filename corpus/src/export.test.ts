// Round trip: bots play full games, we export each as an mjai log, and the
// independent corpus replayer (its own state reconstruction) re-scores every
// win from the log. Every win must agree on han, fu and points.
import { describe, it, expect } from 'vitest';
import { GameEngine, chooseBotAction, toMjaiLog, type Action } from '@mahjong/engine';
import { replayGame } from './replay.js';

function playBotGame(seed: string): Action[] {
  const eng = GameEngine.newGame(seed);
  const log: Action[] = [];
  for (let n = 0; n < 6000; n++) {
    const s = eng.getState();
    if (s.phase === 'game_end') return log;
    let a: Action | null;
    if (s.phase === 'hand_end') a = { type: 'advance' };
    else {
      const seat = s.hand.sub === 'claim' ? eng.pendingClaimants()[0]! : s.hand.turn;
      a = chooseBotAction(eng.publicView(seat));
    }
    eng.apply(a!);
    log.push(a!);
  }
  throw new Error('game did not finish');
}

describe('mjai export', () => {
  it('round-trips: every exported win re-scores identically from the log', () => {
    let wins = 0;
    for (let g = 0; g < 12; g++) {
      const seed = `mjai-${g}`;
      const events = toMjaiLog(seed, {}, playBotGame(seed));
      expect(events[0]!.type).toBe('start_game');
      expect(events.at(-1)!.type).toBe('end_game');
      for (const c of replayGame(events as any)) {
        wins++;
        expect(c.fuHanMatch, `${seed} ${c.kyoku}: ${c.notes.join('; ')}`).toBe(true);
        expect(c.pointsMatch, `${seed} ${c.kyoku}: ${c.notes.join('; ')}`).toBe(true);
      }
    }
    expect(wins).toBeGreaterThan(50);
  });
});

import { replayThroughEngine } from './engine-replay.js';

describe('mjai import: a whole log replayed through the engine', () => {
  it('every exported game replays move by move with identical results', () => {
    for (let g = 0; g < 8; g++) {
      const seed = `imp-${g}`;
      const events = toMjaiLog(seed, {}, playBotGame(seed));
      const hands = replayThroughEngine(events as any);
      const bad = hands.filter((h) => !h.ok);
      expect(bad.map((h) => `${seed} ${h.label}: ${h.notes.join('; ')}`)).toEqual([]);
      expect(hands.length).toBe(events.filter((e) => e.type === 'start_kyoku').length);
    }
  });
});
