// The result screen waits for an explicit Next from every human who is here
// (connected, not away) — and stops waiting for one who leaves.
import { describe, it, expect, afterAll } from 'vitest';
import { WebSocket } from 'ws';

process.env.CLOCK_BASE_MS = '40';
process.env.CLOCK_BANK_MS = '40';
process.env.AWAY_AFTER = '1';
process.env.RESULT_MS = '20000'; // long: Next presses decide, not the timer
process.env.BOT_MIN_MS = '3';
process.env.BOT_JITTER_MS = '3';

const { createGameServer, tables } = await import('./index.js');
const { server } = createGameServer();
await new Promise<void>((r) => server.listen(0, () => r()));
const URL = `ws://localhost:${(server.address() as { port: number }).port}/ws`;
afterAll(() => server.close());

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (cond: () => boolean, ms = 30_000) => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out waiting');
    await sleep(10);
  }
};
function client() {
  const ws = new WebSocket(URL);
  const msgs: any[] = [];
  ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
  const open = new Promise<void>((r) => ws.once('open', () => r()));
  return { ws, msgs, open, send: (o: unknown) => ws.send(JSON.stringify(o)) };
}

/** two idle humans (they go away at once) + two bots, played to the first result */
async function toResult() {
  const tid = Math.random().toString(36).slice(2, 10);
  const a = client();
  const b = client();
  await Promise.all([a.open, b.open]);
  a.send({ t: 'join', table: tid, name: 'A' });
  await until(() => a.msgs.some((m) => m.t === 'joined'));
  b.send({ t: 'join', table: tid, name: 'B' });
  await until(() => b.msgs.some((m) => m.t === 'joined'));
  a.send({ t: 'addbot' });
  a.send({ t: 'addbot' });
  await until(() => tables.get(tid)?.filledCount() === 4);
  a.send({ t: 'start' });
  const t = tables.get(tid)!;
  await until(() => t.engine?.getState().phase === 'hand_end');
  return { a, b, t };
}
const handKey = (t: any) => {
  const s = t.engine.getState();
  return `${s.phase}|${s.roundWind}|${s.kyoku}|${s.honba}`;
};

describe('result screen: Next', () => {
  it('a player back from away must press Next too', async () => {
    const { a, b, t } = await toResult();
    const k = handKey(t);
    a.send({ t: 'back' });
    b.send({ t: 'back' });
    await until(() => !t.away[0] && !t.away[1]);
    a.send({ t: 'next' });
    await sleep(150);
    expect(handKey(t)).toBe(k); // still waiting for B
    b.send({ t: 'next' });
    await until(() => handKey(t) !== k, 2000);
    a.ws.close();
    b.ws.close();
  }, 60_000);

  it('stops waiting for a player who leaves', async () => {
    const { a, b, t } = await toResult();
    const k = handKey(t);
    a.send({ t: 'back' });
    b.send({ t: 'back' });
    await until(() => !t.away[0] && !t.away[1]);
    a.send({ t: 'next' });
    await sleep(100);
    expect(handKey(t)).toBe(k);
    b.ws.close(); // the one we were waiting for leaves
    await until(() => handKey(t) !== k, 2000);
    a.ws.close();
  }, 60_000);
});
