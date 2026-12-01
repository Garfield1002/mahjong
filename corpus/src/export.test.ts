// Round trip: bots play full games, we export each as an mjai log, and the
// independent corpus replayer (its own state reconstruction) re-scores every
// win from the log. Every win must agree on han, fu and points.
import { describe, it, expect } from 'vitest';
import { GameEngine, chooseBotAction, toMjaiLog, type Action, type RuleConfig } from '@mahjong/engine';
import { replayGame } from './replay.js';

function playBotGame(seed: string, rules: Partial<RuleConfig> = {}): Action[] {
  const eng = GameEngine.newGame(seed, rules);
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

import { replayThroughEngine, inferRules } from './engine-replay.js';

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

describe('mjai import: robust to other converters, strict about tampering', () => {
  const failures = (events: any[]) => replayThroughEngine(events).filter((h) => !h.ok);
  const base = toMjaiLog('rob-1', {}, playBotGame('rob-1')) as any[];
  const copy = () => base.map((e) => ({ ...e }));

  it('infers the rules: East-only and no red fives', () => {
    const t = toMjaiLog('t1', { length: 'tonpuusen', aka: 0 }, playBotGame('t1', { length: 'tonpuusen', aka: 0 })) as any[];
    expect(inferRules(t).aka).toBe(0);
    if (!t.some((e) => e.type === 'start_kyoku' && e.bakaze !== 'E')) expect(inferRules(t).length).toBe('tonpuusen');
    expect(inferRules(base)).toEqual({ aka: 1, length: 'hanchan' });
    expect(failures(t)).toEqual([]);
  });

  it('logs without tsumogiri flags replay', () => {
    expect(failures(base.map(({ tsumogiri, ...e }) => e))).toEqual([]);
  });

  it('nine-terminal aborts are recognised without a reason (libriichi logs)', () => {
    let found = 0;
    for (let g = 0; g < 80 && found < 1; g++) {
      const ev = toMjaiLog(`k${g}`, {}, playBotGame(`k${g}`)) as any[];
      if (!ev.some((e) => e.type === 'ryukyoku' && e.reason === 'kyushukyuhai')) continue;
      found++;
      expect(failures(ev.map((e) => (e.type === 'ryukyoku' && e.reason === 'kyushukyuhai' ? { ...e, reason: undefined } : e)))).toEqual([]);
    }
    expect(found).toBe(1);
  });

  it('catches tampered start scores, riichi sticks and win payments', () => {
    const a = copy();
    a[a.findIndex((e, i) => e.type === 'start_kyoku' && i > 5)].scores = [99999, 0, 0, 1];
    expect(failures(a).length).toBeGreaterThan(0);
    const b = copy();
    b[b.findIndex((e, i) => e.type === 'start_kyoku' && i > 5)].kyotaku = 3;
    expect(failures(b).length).toBeGreaterThan(0);
    const c = copy();
    const hi = c.findIndex((e) => e.type === 'hora');
    c[hi].deltas = c[hi].deltas.map((d: number, i: number) => (i === 0 ? d + 100 : i === 1 ? d - 100 : d));
    expect(failures(c).length).toBeGreaterThan(0);
  });

  it("catches a kan dora shown at the wrong time", () => {
    // find a game with an open kan whose dora turns over with the next discard
    for (let g = 0; g < 80; g++) {
      const ev = toMjaiLog(`d${g}`, {}, playBotGame(`d${g}`)) as any[];
      const di = ev.findIndex((e, i) => e.type === 'dora' && ev[i - 1]?.type === 'dahai');
      if (di < 0) continue;
      const types: string[] = ev.slice(0, di).map((e) => e.type);
      const kan = Math.max(types.lastIndexOf('daiminkan'), types.lastIndexOf('kakan'));
      const moved = ev.slice();
      const [d] = moved.splice(di, 1);
      moved.splice(kan + 1, 0, d); // right after the kan, before the replacement draw
      expect(failures(ev)).toEqual([]);
      expect(failures(moved).length).toBeGreaterThan(0);
      return;
    }
    throw new Error('no open kan found');
  });
});
