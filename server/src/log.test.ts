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
    expect((await fetch(`${BASE}/log/logtest.json`)).status).toBe(404); // the record too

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

    // the record for the replay viewer rebuilds the same game, move for move
    const rec: any = await (await fetch(`${BASE}/log/logtest.json`)).json();
    const { GameEngine } = await import('@mahjong/engine');
    const again = GameEngine.replay(rec.seed, rec.rules, rec.actions);
    expect(again.getState().scores).toEqual(t.engine!.getState().scores);
    expect(rec.names).toHaveLength(4);
    tables.delete(t.id);
  });
});

describe('a finished game', () => {
  it('keeps who played it, whoever sits there after, and has its own id', () => {
    const t = new Table('ended');
    for (let i = 0; i < 4; i++) t.addBot();
    t.seats[0] = { token: 'a', name: 'Ana', ws: null, connected: true };
    t.start();
    const over = () => {
      const st = t.engine!.getState();
      st.phase = 'game_end';
      st.standings = [0, 1, 2, 3].map((seat, i) => ({ seat, score: 25000, placement: i + 1, finalPoints: 0 }));
      return (t.viewMsg(0) as { ended?: { id: string; seats: { name: string; bot?: boolean }[] } }).ended!;
    };
    expect(t.viewMsg(0)).not.toHaveProperty('ended');
    const first = over();
    expect(first.seats[0]).toEqual({ name: 'Ana' });
    expect(first.seats[1]).toEqual({ name: 'Bot 2', bot: true });
    t.seats[0] = { token: 'b', name: 'Late', ws: null, connected: true };
    expect(over()).toEqual(first);
    expect(Table.restore(t.snapshot()).ended).toEqual(first);
    t.rematch();
    expect(over().id).not.toBe(first.id);
  });
});

describe('play again', () => {
  it('rematch restarts the same table with a running session total', async () => {
    const { WebSocket } = await import('ws');
    const ws = new WebSocket(BASE.replace('http', 'ws') + '/ws');
    const msgs: any[] = [];
    ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
    await new Promise((r) => ws.once('open', r));
    ws.send(JSON.stringify({ t: 'join', table: 'again', name: 'H' }));
    await new Promise((r) => setTimeout(r, 100));
    ws.send(JSON.stringify({ t: 'clock', preset: 'relaxed' }));
    for (let i = 0; i < 3; i++) ws.send(JSON.stringify({ t: 'addbot' }));
    await new Promise((r) => setTimeout(r, 100));
    const t = tables.get('again')!;
    expect(t.clockPreset).toBe('relaxed');
    ws.send(JSON.stringify({ t: 'start' }));
    await new Promise((r) => setTimeout(r, 100));
    // jump to the end of the game
    const st = t.engine!.getState();
    st.phase = 'game_end';
    st.standings = [0, 1, 2, 3].map((seat, i) => ({ seat, score: 25000, placement: i + 1, finalPoints: [30, 10, -10, -30][i]! }));
    const seedBefore = t.seed;
    ws.send(JSON.stringify({ t: 'rematch' }));
    await new Promise((r) => setTimeout(r, 150));
    expect(t.engine!.getState().phase).toBe('playing');
    expect(t.seed).not.toBe(seedBefore);
    expect(t.session).toEqual({ games: 1, totals: [30, 10, -10, -30] });
    const lob = [...msgs].reverse().find((m) => m.t === 'lobby');
    expect(lob.lobby.session.games).toBe(1);
    ws.close();
    tables.delete('again');
  });

  /** two humans and two bots, at the final standings */
  async function atTheEnd(id: string) {
    const { WebSocket } = await import('ws');
    const join = async (name: string) => {
      const ws = new WebSocket(BASE.replace('http', 'ws') + '/ws');
      const msgs: any[] = [];
      ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
      await new Promise((r) => ws.once('open', r));
      ws.send(JSON.stringify({ t: 'join', table: id, name }));
      await new Promise((r) => setTimeout(r, 80));
      return { ws, msgs, send: (o: unknown) => ws.send(JSON.stringify(o)) };
    };
    const host = await join('Host');
    const friend = await join('Friend');
    host.send({ t: 'addbot' });
    host.send({ t: 'addbot' });
    host.send({ t: 'start' });
    await new Promise((r) => setTimeout(r, 100));
    const t = tables.get(id)!;
    const st = t.engine!.getState();
    st.phase = 'game_end';
    st.standings = [0, 1, 2, 3].map((seat, i) => ({ seat, score: 25000, placement: i + 1, finalPoints: 0 }));
    const phase = () => t.engine!.getState().phase;
    const wait = () => new Promise((r) => setTimeout(r, 120));
    const done = () => (host.ws.close(), friend.ws.close(), tables.delete(id));
    return { host, friend, t, phase, wait, done };
  }

  it('waits for the host and every player', async () => {
    const { host, friend, t, phase, wait, done } = await atTheEnd('againall');
    friend.send({ t: 'rematch' });
    friend.send({ t: 'rematch' }); // twice is still one player
    await wait();
    expect(phase()).toBe('game_end');
    expect(host.msgs.filter((m) => m.t === 'lobby').at(-1).lobby.again).toEqual([1]);
    host.send({ t: 'rematch' });
    await wait();
    expect(phase()).toBe('playing');
    expect(t.session.games).toBe(1);
    expect(host.msgs.filter((m) => m.t === 'lobby').at(-1).lobby.again).toBeUndefined();
    done();
  });

  it('waits even for a player whose seat a bot was playing', async () => {
    const { host, t, phase, wait, done } = await atTheEnd('againaway');
    t.away[1] = true;
    host.send({ t: 'rematch' });
    await wait();
    expect(phase()).toBe('game_end');
    done();
  });

  it('stops waiting for a player who leaves, and a bot plays their seat', async () => {
    const { host, friend, t, phase, wait, done } = await atTheEnd('againgone');
    host.send({ t: 'rematch' });
    await wait();
    expect(phase()).toBe('game_end');
    friend.ws.close();
    await wait();
    expect(phase()).toBe('playing');
    expect(t.away).toEqual([false, true, false, false]);
    done();
  });

  it('stops waiting for a player the host removes', async () => {
    const { host, phase, wait, done } = await atTheEnd('againkick');
    host.send({ t: 'rematch' });
    await wait();
    host.send({ t: 'kick', seat: 1 });
    await wait();
    expect(phase()).toBe('playing');
    done();
  });
});
