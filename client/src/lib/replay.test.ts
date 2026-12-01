import { describe, it, expect } from 'vitest';
import { GameEngine, chooseBotAction, type Action } from '@mahjong/engine';
import { Replay } from './replay';

function botGame(seed: string): Action[] {
  const eng = GameEngine.newGame(seed, { length: 'tonpuusen' });
  const log: Action[] = [];
  while (eng.getState().phase !== 'game_end') {
    const s = eng.getState();
    const a: Action = s.phase === 'hand_end' ? { type: 'advance' } : chooseBotAction(eng.publicView(s.hand.sub === 'claim' ? eng.pendingClaimants()[0]! : s.hand.turn))!;
    eng.apply(a);
    log.push(a);
  }
  return log;
}

describe('replay viewer model', () => {
  const actions = botGame('rv-1');
  const rec = { seed: 'rv-1', rules: { length: 'tonpuusen' as const }, actions, names: ['A', 'B', 'C', 'D'] };

  it('has a frame per visible move, a start per hand, and ends on the final standings', () => {
    const r = new Replay(rec);
    expect(r.frames).toBe(actions.filter((a) => a.type !== 'pass').length + 1);
    expect(r.handStarts.length).toBe(actions.filter((a) => a.type === 'advance').length + 1);
    expect(r.view(r.frames - 1, 0).phase).toBe('game_end');
    expect(r.view(0, 0).phase).toBe('playing');
  });

  it('shows the same table going back as going forward, from any seat', () => {
    const r = new Replay(rec);
    const f = Math.floor(r.frames / 2);
    const fwd = JSON.stringify(r.view(f, 2));
    r.view(r.frames - 1, 2);
    expect(JSON.stringify(r.view(f, 2))).toBe(fwd);
    // only that seat's own hand is shown, and nothing is offered
    const v = r.view(f, 1);
    expect(v.seats.filter((s) => s.hand).map((s) => s.seat)).toEqual([1]);
    expect(v.legal).toEqual([]);
    expect(v.seats[1]!.name).toBe('B');
  });

  it('knows which hand a frame is in', () => {
    const r = new Replay(rec);
    expect(r.handOf(0)).toBe(0);
    expect(r.handOf(r.handStarts[1]!)).toBe(1);
    expect(r.handOf(r.frames - 1)).toBe(r.handStarts.length - 1);
  });
});
