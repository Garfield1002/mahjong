import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from './persist.js';
import { Table } from './table.js';

const stub = () => ({ sent: [] as unknown[], send(s: string) { this.sent.push(JSON.parse(s)); } });

function advance(t: Table, steps: number) {
  const eng = t.engine!;
  for (let i = 0; i < steps && eng.getState().phase !== 'game_end'; i++) {
    if (eng.getState().phase === 'hand_end') {
      t.advanceHand();
      continue;
    }
    const h = eng.getState().hand;
    if (h.sub === 'action') {
      const legal = eng.legalActions(h.turn);
      const disc = legal.find((a) => a.type === 'discard');
      if (disc) t.applyAction(h.turn, disc);
    } else {
      for (const [seat, kinds] of h.claims!.eligible) {
        if (h.claims!.responses.has(seat)) continue;
        t.applyAction(seat, kinds.includes('ron') ? { type: 'ron', seat } : { type: 'pass', seat });
        if (eng.getState().hand.sub !== 'claim') break;
      }
    }
  }
}

function keyState(t: Table) {
  const s = t.engine!.getState();
  return {
    scores: s.scores,
    roundWind: s.roundWind,
    kyoku: s.kyoku,
    honba: s.honba,
    dealer: s.dealer,
    turn: s.hand.turn,
    sub: s.hand.sub,
    discards: s.hand.discardCount.reduce((a, b) => a + b, 0),
  };
}

describe('persistence', () => {
  it('snapshots and restores an in-progress game to identical state', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mahjong-'));
    const store = new Store(dir);

    const t = new Table('tbl1');
    const tokens = [0, 1, 2, 3].map((i) => t.join(`P${i}`, stub() as any)!.token);
    t.start();
    advance(t, 30);
    const before = keyState(t);
    store.save(t);

    // fresh store reading from disk
    const restored = new Store(dir).loadAll();
    expect(restored).toHaveLength(1);
    const r = restored[0]!;
    expect(r.id).toBe('tbl1');
    expect(r.started).toBe(true);
    expect(keyState(r)).toEqual(before);
    // seats carried over, disconnected until reconnect
    expect(r.connectedCount()).toBe(0);

    // reconnect by the original token lands on the same seat
    const again = r.join('P0-back', stub() as any, tokens[0]);
    expect(again!.seat).toBe(0);
    expect(r.connectedCount()).toBe(1);
  });

  it('round-trips a lobby (not yet started) table', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mahjong-'));
    const t = new Table('lob');
    t.join('A', stub() as any);
    t.join('B', stub() as any);
    new Store(dir).save(t);
    const [r] = new Store(dir).loadAll();
    expect(r!.started).toBe(false);
    expect(r!.filledCount()).toBe(2);
    expect(r!.engine).toBeNull();
  });
});
