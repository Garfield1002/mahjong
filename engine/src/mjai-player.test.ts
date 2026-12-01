import { describe, it, expect } from 'vitest';
import { GameEngine } from './game/engine.js';
import { chooseBotAction } from './bot.js';
import { mjaiRecorder } from './mjai.js';
import { mjaiForSeat, actionToMjai, mjaiToAction } from './mjai-player.js';
import type { Action } from './game/types.js';

describe('seating an mjai bot', () => {
  it("every move round-trips through the bot's mjai messages, over whole games", () => {
    let checked = 0;
    for (let g = 0; g < 4; g++) {
      const eng = GameEngine.newGame(`mp-${g}`, { length: 'tonpuusen' });
      const rec = mjaiRecorder(eng);
      for (let n = 0; n < 6000 && eng.getState().phase !== 'game_end'; n++) {
        const s = eng.getState();
        if (s.phase === 'hand_end') { rec.apply({ type: 'advance' }); continue; }
        const seat = s.hand.sub === 'claim' ? eng.pendingClaimants()[0]! : s.hand.turn;
        const view = eng.publicView(seat);
        const a = chooseBotAction(view)!;
        const msgs = actionToMjai(a, view);
        let reached = false;
        let back: Action | 'reach' | null = null;
        for (const m of msgs) {
          back = mjaiToAction(m, view, reached);
          if (back === 'reach') reached = true;
        }
        expect(back, `${a.type} -> ${JSON.stringify(msgs)}`).toEqual(a);
        checked++;
        rec.apply(a);
      }
      expect(eng.getState().phase).toBe('game_end');
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it("a seat's stream hides the other hands and draws, and nothing else", () => {
    const eng = GameEngine.newGame('mp-view');
    const rec = mjaiRecorder(eng);
    for (let i = 0; i < 12; i++) {
      const s = eng.getState();
      const seat = s.hand.sub === 'claim' ? eng.pendingClaimants()[0]! : s.hand.turn;
      rec.apply(chooseBotAction(eng.publicView(seat))!);
    }
    const mine = mjaiForSeat(rec.events, 2);
    expect(mine[0]).toMatchObject({ type: 'start_game', id: 2 });
    const start = mine.find((e) => e.type === 'start_kyoku')! as any;
    expect(start.tehais[2].every((t: string) => t !== '?')).toBe(true);
    expect(start.tehais.filter((_: unknown, i: number) => i !== 2).flat().every((t: string) => t === '?')).toBe(true);
    for (const e of mine as any[]) if (e.type === 'tsumo') expect(e.pai === '?').toBe(e.actor !== 2);
    expect(mine.filter((e) => e.type === 'dahai')).toEqual(rec.events.filter((e) => e.type === 'dahai'));
  });

  it('refuses an illegal reply', () => {
    const eng = GameEngine.newGame('mp-bad');
    const view = eng.publicView(0);
    expect(() => mjaiToAction({ type: 'pon', actor: 0, consumed: ['1m', '1m'] }, view)).toThrow();
    expect(() => mjaiToAction({ type: 'dahai', actor: 0, pai: 'C', tsumogiri: false }, eng.publicView(1))).toThrow();
  });
});
