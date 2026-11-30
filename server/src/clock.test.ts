// Phase 2: absent players. The turn clock plays a safe move when time runs
// out, a seat that keeps timing out (or stays disconnected) goes to the bot,
// and the result screen never waits forever.
import { describe, it, expect, afterAll } from 'vitest';
import { WebSocket } from 'ws';

process.env.CLOCK_BASE_MS = '60';
process.env.CLOCK_BANK_MS = '90';
process.env.AWAY_AFTER = '3';
process.env.AWAY_DISCONNECT_MS = '200';
process.env.RESULT_MS = '250';
process.env.BOT_MIN_MS = '5';
process.env.BOT_JITTER_MS = '5';

const { createGameServer, tables } = await import('./index.js');
const { server } = createGameServer();
await new Promise<void>((r) => server.listen(0, () => r()));
const URL = `ws://localhost:${(server.address() as { port: number }).port}/ws`;
afterAll(() => server.close());

type Msg = { t: string; [k: string]: any };
function client() {
  const ws = new WebSocket(URL);
  const msgs: Msg[] = [];
  ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
  const open = new Promise<void>((r) => ws.once('open', () => r()));
  const send = (o: unknown) => ws.send(JSON.stringify(o));
  const lastView = () => [...msgs].reverse().find((m) => m.t === 'view');
  return { ws, msgs, open, send, lastView };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (cond: () => boolean, ms = 4000) => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out waiting');
    await sleep(10);
  }
};

/** one human (who never acts) + 3 bots, game started */
async function idleTable() {
  const tid = Math.random().toString(36).slice(2, 10);
  const c = client();
  await c.open;
  c.send({ t: 'join', table: tid, name: 'Idle' });
  await until(() => c.msgs.some((m) => m.t === 'joined'));
  for (let i = 0; i < 3; i++) c.send({ t: 'addbot' });
  await until(() => tables.get(tid)?.filledCount() === 4);
  c.send({ t: 'start' });
  await until(() => !!c.lastView());
  return { c, tid, t: tables.get(tid)! };
}

describe('turn clock', () => {
  it('plays for an idle player, then hands the seat to the bot after 3 timeouts', async () => {
    const { c, t } = await idleTable();
    await until(() => t.timeouts[0]! >= 1, 6000);
    // a timed-out turn was played (the human never sent anything)
    expect(t.actionLog.some((a) => a.type !== 'advance' && 'seat' in a && a.seat === 0)).toBe(true);
    await until(() => t.away[0] === true, 8000);
    // views tell everyone who is away
    await until(() => (c.lastView()?.away ?? []).includes(0));
    // "I'm back" returns the seat
    c.send({ t: 'back' });
    await until(() => t.away[0] === false);
    expect(t.timeouts[0]).toBe(0);
    c.ws.close();
  });

  it('sends the deciding human their clock with views', async () => {
    const { c, t } = await idleTable();
    await until(() => (c.lastView()?.clocks ?? []).some((k: any) => k.seat === 0), 6000);
    const k = c.lastView()!.clocks.find((x: any) => x.seat === 0);
    expect(k.base).toBeLessThanOrEqual(60);
    expect(k.bank).toBeLessThanOrEqual(90);
    expect(t.pendingSince[0]).not.toBeNull();
    c.ws.close();
  });

  it('a disconnected player is played by the bot, and gets the seat back on reconnect', async () => {
    const { c, tid, t } = await idleTable();
    const token = c.msgs.find((m) => m.t === 'joined')!.token;
    c.ws.close();
    await until(() => t.away[0] === true, 3000);
    const back = client();
    await back.open;
    back.send({ t: 'join', table: tid, name: 'Idle', token });
    await until(() => t.away[0] === false);
    back.ws.close();
  });
});

describe('result screen', () => {
  it('moves on by itself even if a human never taps Next', async () => {
    const { c, t } = await idleTable();
    // the idle human goes to the bot, so hands finish quickly
    await until(() => t.engine!.getState().phase === 'hand_end', 30_000);
    const kyoku = `${t.engine!.getState().roundWind}-${t.engine!.getState().kyoku}-${t.engine!.getState().honba}`;
    await until(() => {
      const s = t.engine!.getState();
      return s.phase !== 'hand_end' || `${s.roundWind}-${s.kyoku}-${s.honba}` !== kyoku;
    }, 3000);
    c.ws.close();
  }, 40_000);
});
