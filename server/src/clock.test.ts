// Phase 2: absent players. The turn clock plays a safe move when time runs
// out, a seat that keeps timing out (or stays disconnected) goes to the bot,
// and the result screen never waits forever.
import { describe, it, expect, afterAll } from 'vitest';
import { WebSocket } from 'ws';
import { chooseBotAction } from '@mahjong/engine';

process.env.CLOCK_BASE_MS = '60';
process.env.CLOCK_BANK_MS = '90';
process.env.AWAY_AFTER = '3';
process.env.AWAY_DISCONNECT_MS = '200';
process.env.RESULT_MS = '250';
process.env.OFF_CAP_MS = '1500';
process.env.OFF_RESULT_MS = '2500';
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
async function idleTable(clock?: 'off') {
  const tid = Math.random().toString(36).slice(2, 10);
  const c = client();
  await c.open;
  c.send({ t: 'join', table: tid, name: 'Idle' });
  await until(() => c.msgs.some((m) => m.t === 'joined'));
  if (clock) c.send({ t: 'clock', preset: clock });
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

// ---- Phase 2 review (2026-11-30) ----
const { Table } = await import('./table.js');
const stub = () => ({ send() {}, close() {} }) as any;

describe('review: clock fairness and privacy', () => {
  /** 4 humans on stub sockets, played by tsumogiri until a claim window opens for `pred` */
  function toClaim(pred: (t: InstanceType<typeof Table>, seat: number) => boolean) {
    for (let n = 0; n < 40; n++) {
      const t = new Table(`priv${n}`);
      t.seed = `p-${n}`;
      for (let i = 0; i < 4; i++) t.join(`P${i}`, stub());
      t.start();
      t.newHandClocks(90);
      for (let k = 0; k < 300; k++) {
        const st = t.engine!.getState();
        if (st.phase !== 'playing') break;
        if (st.hand.sub === 'claim') {
          const seat = t.engine!.pendingClaimants()[0]!;
          if (pred(t, seat)) return { t, seat };
          t.autoPassClaims();
          continue;
        }
        const s = st.hand.turn;
        t.applyAction(s, t.engine!.legalActions(s).find((a) => a.type === 'discard')!);
      }
    }
    throw new Error('no such claim window');
  }

  it('in a claim window, only your own clock is sent (who can call stays hidden)', () => {
    const { t, seat } = toClaim(() => true);
    t.syncClock(Date.now(), 60);
    const other = [0, 1, 2, 3].find((i) => i !== seat && !t.engine!.pendingClaimants().includes(i))!;
    const theirs = t.viewMsg(other) as any;
    expect(theirs.clocks.some((c: any) => c.seat === seat)).toBe(false);
    const mine = t.viewMsg(seat) as any;
    expect(mine.clocks.some((c: any) => c.seat === seat)).toBe(true);
  });

  it('a new decision (passing into your own draw) restarts the free time', () => {
    // a chi window: the claimant is the next player, who draws if everyone passes
    const { t, seat } = toClaim((tt, s) => tt.engine!.getState().hand.claims!.eligible.size === 1 && (tt.engine!.getState().hand.claims!.from + 1) % 4 === s);
    const t0 = 1_000_000;
    t.syncClock(t0, 60);
    expect(t.pendingSince[seat]).toBe(t0);
    t.applyAction(seat, { type: 'pass', seat });
    t.syncClock(t0 + 100, 60); // 100 ms spent on the claim: 40 ms of overtime
    expect(t.engine!.getState().hand.turn).toBe(seat);
    expect(t.pendingSince[seat]).toBe(t0 + 100); // a fresh decision…
    expect(t.bank[seat]).toBe(50); // …and the bank paid only the claim's overtime
  });
});

describe('review: reconnects and the result screen', () => {
  it('an old disconnect timer does not mark a returning player away early', async () => {
    const { c, tid, t } = await idleTable();
    const token = c.msgs.find((m) => m.t === 'joined')!.token;
    c.ws.close(); // drop 1
    await sleep(60);
    const c2 = client();
    await c2.open;
    c2.send({ t: 'join', table: tid, name: 'Idle', token });
    await until(() => c2.msgs.some((m) => m.t === 'joined'));
    t.away[0] = false;
    await sleep(60);
    c2.ws.close(); // drop 2, ~120 ms after drop 1
    await sleep(110); // drop 1's timer fires now (200 ms), drop 2 is only ~110 ms old
    expect(t.away[0]).toBe(false);
    await until(() => t.away[0] === true, 1000); // drop 2's own timer does it
  });

  it('a reconnect gets joined first, then a view with clocks', async () => {
    const { c, tid } = await idleTable();
    const token = c.msgs.find((m) => m.t === 'joined')!.token;
    c.ws.close();
    const c2 = client();
    await c2.open;
    c2.send({ t: 'join', table: tid, name: 'Idle', token });
    await until(() => c2.msgs.some((m) => m.t === 'view'));
    const order = c2.msgs.map((m) => m.t);
    expect(order.indexOf('joined')).toBeLessThan(order.indexOf('view'));
    const v = c2.msgs.find((m) => m.t === 'view')!;
    expect(v.clocks).toBeDefined();
    expect(v.away).toBeDefined();
    c2.ws.close();
  });
});

describe('no clock', () => {
  it('never hurries a player and shows no clocks', async () => {
    const { c, t } = await idleTable('off');
    expect(t.clockPreset).toBe('off');
    // many normal clock lengths pass: the idle human is neither played for nor sent away
    await sleep(800);
    expect(t.timeouts[0]).toBe(0);
    expect(t.away[0]).toBe(false);
    expect(c.lastView()!.clocks).toEqual([]);
    c.ws.close();
  });

  it('but one idle seat cannot hold the table: past the cap it is played, then the bot takes it', async () => {
    const { c, t } = await idleTable('off');
    await until(() => t.timeouts[0]! >= 1, 4000);
    await until(() => t.away[0] === true, 12000);
    c.ws.close();
  }, 20000);

  it('the result waits past the usual time for Next', async () => {
    const { c, t } = await idleTable('off');
    // the human plays (the bot's choice) until the hand ends
    let sent = '';
    await until(() => {
      const v = c.lastView()?.view;
      if (t.engine!.getState().phase !== 'playing') return true;
      if (v?.legal?.length) {
        const key = JSON.stringify(v.legal);
        if (key !== sent) {
          sent = key;
          c.send({ t: 'action', action: chooseBotAction(v) });
        }
      }
      return false;
    }, 20000);
    await sleep(600); // RESULT_MS is 250 here
    expect(t.engine!.getState().phase).toBe('hand_end');
    c.send({ t: 'next' });
    await until(() => t.engine!.getState().phase === 'playing');
    c.ws.close();
  });

  it('a result nobody dismisses moves on after its cap', async () => {
    const { c, t } = await idleTable('off');
    // play to a hand end (the human plays the bot's choice), then never press Next
    let sent = '';
    await until(() => {
      const v = c.lastView()?.view;
      if (t.engine!.getState().phase !== 'playing') return true;
      if (v?.legal?.length) {
        const key = JSON.stringify(v.legal);
        if (key !== sent) {
          sent = key;
          c.send({ t: 'action', action: chooseBotAction(v) });
        }
      }
      return false;
    }, 20000);
    expect(t.engine!.getState().phase).toBe('hand_end');
    await until(() => t.engine!.getState().phase !== 'hand_end', 5000); // OFF_RESULT_MS is 2500 here
    c.ws.close();
  }, 30000);
});
