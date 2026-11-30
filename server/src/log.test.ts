// The game log: served as mjai only once the game is over (mid-game it would
// reveal every hand), and the per-hand history the client shows at the end.
import { describe, it, expect, afterAll } from 'vitest';
import { chooseBotAction } from '@mahjong/engine';

const { createGameServer, tables } = await import('./index.js');
const { Table } = await import('./table.js');
const { server } = createGameServer();
await new Promise<void>((r) => server.listen(0, () => r()));
const BASE = `http://localhost:${(server.address() as { port: number }).port}`;
afterAll(() => server.close());

describe('game log', () => {
  it('is refused mid-game, then served as mjai at the end, with a hand history', async () => {
    const t = new Table('logtest');
    for (let i = 0; i < 4; i++) t.addBot();
    t.start();
    tables.set(t.id, t);
    expect((await fetch(`${BASE}/log/logtest.mjai.jsonl`)).status).toBe(404); // in progress

    for (let n = 0; n < 8000 && t.engine!.getState().phase !== 'game_end'; n++) {
      const st = t.engine!.getState();
      if (st.phase === 'hand_end') {
        t.recordHand();
        t.advanceHand();
        continue;
      }
      const seat = st.hand.sub === 'claim' ? t.engine!.pendingClaimants()[0]! : st.hand.turn;
      expect(t.applyAction(seat, chooseBotAction(t.engine!.publicView(seat))!)).toBeNull();
    }
    expect(t.engine!.getState().phase).toBe('game_end');
    expect(t.history.length).toBeGreaterThan(3);

    const res = await fetch(`${BASE}/log/logtest.mjai.jsonl`);
    expect(res.status).toBe(200);
    const lines = (await res.text()).trim().split('\n').map((l) => JSON.parse(l));
    expect(lines[0].type).toBe('start_game');
    expect(lines.at(-1).type).toBe('end_game');
    expect(lines.filter((e) => e.type === 'start_kyoku').length).toBe(t.history.length);
    tables.delete(t.id);
  });
});
