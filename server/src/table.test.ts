import { describe, it, expect } from 'vitest';
import { Table } from './table.js';
import type { ServerMsg } from '@mahjong/shared';

interface StubWs {
  sent: ServerMsg[];
  send(s: string): void;
}
const stub = (): StubWs => ({ sent: [], send(s: string) { this.sent.push(JSON.parse(s)); } });

function joinFour(t: Table) {
  const ws = [stub(), stub(), stub(), stub()];
  const res = ws.map((w, i) => t.join(`P${i + 1}`, w as any));
  return { ws, res };
}

describe('Table', () => {
  it('seats four players and tracks the host', () => {
    const t = new Table('abc');
    const { res } = joinFour(t);
    expect(res.map((r) => r!.seat)).toEqual([0, 1, 2, 3]);
    expect(t.filledCount()).toBe(4);
    expect(t.isHost(res[0]!.token)).toBe(true);
    expect(t.isHost(res[1]!.token)).toBe(false);
    expect(t.canStart(res[0]!.token)).toBe(true);
    expect(t.canStart(res[1]!.token)).toBe(false); // not host
  });

  it('rejects a 5th player', () => {
    const t = new Table('abc');
    joinFour(t);
    expect(t.join('P5', stub() as any)).toBeNull();
  });

  it('starts and broadcasts a correct per-seat view', () => {
    const t = new Table('abc');
    const { ws } = joinFour(t);
    t.start();
    t.broadcastViews();
    for (let i = 0; i < 4; i++) {
      const view = (ws[i]!.sent.find((m) => m.t === 'view') as any)?.view;
      expect(view).toBeDefined();
      expect(view.you).toBe(i);
      // own hand is visible, opponents are counts only
      const me = view.seats.find((s: any) => s.seat === i);
      const other = view.seats.find((s: any) => s.seat !== i);
      expect(me.hand).toBeDefined();
      expect(other.hand).toBeUndefined();
    }
  });

  it('applies a legal action and rejects acting for another seat', () => {
    const t = new Table('abc');
    joinFour(t);
    t.start();
    const eng = t.engine!;
    const turn = eng.getState().hand.turn;
    const legal = eng.legalActions(turn);
    const discard = legal.find((a) => a.type === 'discard')!;
    expect(t.applyAction(turn, discard)).toBeNull();
    // someone else cannot submit that action
    expect(t.applyAction((turn + 1) % 4, discard)).toMatch(/another seat/);
  });

  it('auto-passes an open claim window (claim-timer behaviour)', () => {
    const t = new Table('abc');
    joinFour(t);
    t.start();
    const eng = t.engine!;
    // discard first-legal until a claim window opens
    let opened = false;
    for (let i = 0; i < 3000 && eng.getState().phase !== 'game_end'; i++) {
      if (eng.getState().phase === 'hand_end') {
        t.advanceHand();
        continue;
      }
      const h = eng.getState().hand;
      if (h.sub === 'claim') {
        opened = true;
        break;
      }
      const d = eng.legalActions(h.turn).find((a) => a.type === 'discard')!;
      t.applyAction(h.turn, d);
    }
    expect(opened).toBe(true);
    // nobody responded; the timeout handler must resolve the window
    t.autoPassClaims();
    expect(eng.getState().hand.sub).not.toBe('claim');
  });

  it('reconnects by token to the same seat', () => {
    const t = new Table('abc');
    const { ws, res } = joinFour(t);
    t.disconnect(ws[0] as any);
    expect(t.connectedCount()).toBe(3);
    const again = t.join('P1-again', stub() as any, res[0]!.token);
    expect(again!.seat).toBe(0);
    expect(t.connectedCount()).toBe(4);
  });
});
