// Regression tests for the launch-readiness review (2026-11-30): each one
// reproduces a finding against a real server or table, and must stay green.
import { describe, it, expect, afterAll } from 'vitest';
import { WebSocket } from 'ws';

// timers short enough to observe; read by index.ts at import time
process.env.LOBBY_FREE_MS = '150';
process.env.HEARTBEAT_MS = '120';
process.env.BOT_MIN_MS = '5';
process.env.BOT_JITTER_MS = '5';
process.env.CLAIM_MS = '50';

const { createGameServer, tables, sweepTables, rearm } = await import('./index.js');
const { Table } = await import('./table.js');
const { parseClientMsg, matchLegal } = await import('./validate.js');

const { server } = createGameServer();
await new Promise<void>((r) => server.listen(0, () => r()));
const URL = `ws://localhost:${(server.address() as { port: number }).port}/ws`;
afterAll(() => server.close());

type Msg = { t: string; [k: string]: any };
/** a test client that records every message */
function client(opts: { autoPong?: boolean } = {}) {
  const ws = new WebSocket(URL, { autoPong: opts.autoPong ?? true });
  const msgs: Msg[] = [];
  ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
  const open = new Promise<void>((r) => ws.once('open', () => r()));
  const closed = new Promise<number>((r) => ws.once('close', (code) => r(code)));
  const send = (o: unknown) => ws.send(typeof o === 'string' ? o : JSON.stringify(o));
  const next = (t: string, ms = 2000) =>
    new Promise<Msg>((res, rej) => {
      const t0 = Date.now();
      const tick = () => {
        const i = msgs.findIndex((m) => m.t === t);
        if (i >= 0) return res(msgs.splice(i, 1)[0]!);
        if (Date.now() - t0 > ms) return rej(new Error(`no ${t} (got ${msgs.map((m) => m.t).join(',')})`));
        setTimeout(tick, 10);
      };
      tick();
    });
  return { ws, msgs, open, closed, send, next };
}
const id = () => Math.random().toString(36).slice(2, 10);
const stub = () => ({ send() {}, close() {} }) as any;

describe('a hostile client cannot take the server down', () => {
  it('survives malformed frames and keeps serving', async () => {
    const c = client();
    await c.open;
    for (const f of ['null', '42', '"x"', '[]', '{"t":"action","action":null}', '{"t":"action"}', '{"t":"join"}', '{"t":"join","table":"../../etc"}', '{"t":"rules","rules":{"uma":null}}', '{"t":"kick","seat":"x"}', 'not json']) c.send(f);
    await new Promise((r) => setTimeout(r, 100));
    // every malformed frame gets an error (the rules one is valid once unknown
    // keys are stripped, and ignored because this socket isn't seated)
    expect(c.msgs.filter((m) => m.t === 'error').length).toBe(10);
    // the server is still up for everyone
    const d = client();
    await d.open;
    d.send({ t: 'join', table: id(), name: 'Ok' });
    expect((await d.next('joined')).seat).toBe(0);
    c.ws.close();
    d.ws.close();
  });

  it('closes a connection that sends an oversized frame', async () => {
    const c = client();
    await c.open;
    c.send(JSON.stringify({ t: 'join', table: id(), name: 'x'.repeat(100_000) }));
    expect(await c.closed).toBe(1009); // message too big
  });

  it('caps and cleans names; validates table ids and rules', () => {
    const j = parseClientMsg(JSON.stringify({ t: 'join', table: 'abc123', name: 'A\u0000B' + 'x'.repeat(50) }));
    expect(j.ok && j.value.t === 'join' && j.value.name).toBe('AB' + 'x'.repeat(14));
    expect(parseClientMsg(JSON.stringify({ t: 'join', table: 'a/b', name: 'x' })).ok).toBe(false);
    expect(parseClientMsg(JSON.stringify({ t: 'join', table: 'ABC', name: 'x' })).ok).toBe(false);
    const r = parseClientMsg(JSON.stringify({ t: 'rules', rules: { aka: 1, startPoints: -5 } }));
    expect(r.ok && r.value.t === 'rules' && r.value.rules).toEqual({ aka: 1 });
    expect(parseClientMsg(JSON.stringify({ t: 'rules', rules: { aka: 9 } })).ok).toBe(false);
  });
});

describe('only offered moves are applied', () => {
  it('rejects a ron, pon or kan that was not offered', () => {
    const t = new Table('legal');
    for (let i = 0; i < 4; i++) t.join(`P${i}`, stub());
    t.start();
    const turn = t.engine!.getState().hand.turn;
    // nobody is offered ron/pon on their own turn
    expect(t.applyAction(turn, { type: 'ron', seat: turn })).toMatch(/not available/);
    expect(t.applyAction(turn, { type: 'pon', seat: turn })).toMatch(/not available/);
    expect(t.applyAction(turn, { type: 'ankan', seat: turn, kind: 0 })).toMatch(/not available/);
    // play until a claim window that offers some seat only a subset of calls
    for (let n = 0; n < 400; n++) {
      const st = t.engine!.getState();
      if (st.phase !== 'playing') break;
      if (st.hand.sub === 'claim') {
        const seat = t.engine!.pendingClaimants()[0]!;
        const legal = t.engine!.legalActions(seat);
        if (!legal.some((a) => a.type === 'ron')) {
          expect(t.applyAction(seat, { type: 'ron', seat })).toMatch(/not available/);
          return;
        }
        t.autoPassClaims();
        continue;
      }
      const s = st.hand.turn;
      const d = t.engine!.legalActions(s).find((a) => a.type === 'discard')!;
      expect(t.applyAction(s, d)).toBeNull();
    }
    throw new Error('never saw a claim window');
  });

  it('can drop but never add a riichi flag', () => {
    const legal = [{ type: 'discard' as const, seat: 0, tileId: 5 }];
    expect(matchLegal({ type: 'discard', seat: 0, tileId: 5, riichi: true }, legal)).toBeNull();
    const withRiichi = [{ type: 'discard' as const, seat: 0, tileId: 5, riichi: true }];
    expect(matchLegal({ type: 'discard', seat: 0, tileId: 5 }, withRiichi)).toEqual({ type: 'discard', seat: 0, tileId: 5 });
  });
});

describe('restore after a restart', () => {
  it('logs timed-out claim passes so the game replays identically', () => {
    const t = new Table('replay');
    for (let i = 0; i < 4; i++) t.join(`P${i}`, stub());
    t.start();
    let timeouts = 0;
    for (let n = 0; n < 2000 && timeouts < 6; n++) {
      const st = t.engine!.getState();
      if (st.phase !== 'playing') break;
      if (st.hand.sub === 'claim') {
        t.autoPassClaims();
        timeouts++;
        continue;
      }
      const s = st.hand.turn;
      t.applyAction(s, t.engine!.legalActions(s).find((a) => a.type === 'discard')!);
    }
    expect(timeouts).toBeGreaterThan(0);
    const back = Table.restore(JSON.parse(JSON.stringify(t.snapshot())));
    expect(back.engine!.publicView(0)).toEqual(t.engine!.publicView(0));
  });

  it('re-arms bots on a restored table', async () => {
    const t = new Table(id());
    for (let i = 0; i < 4; i++) t.addBot();
    t.start();
    const restored = Table.restore(JSON.parse(JSON.stringify(t.snapshot())));
    tables.set(restored.id, restored);
    const before = restored.actionLog.length;
    rearm(restored);
    await new Promise((r) => setTimeout(r, 300));
    expect(restored.actionLog.length).toBeGreaterThan(before);
    tables.delete(restored.id);
  });
});

describe('seats', () => {
  it('gives one connection one seat', async () => {
    const c = client();
    await c.open;
    const tid = id();
    c.send({ t: 'join', table: tid, name: 'A' });
    await c.next('joined');
    c.send({ t: 'join', table: tid, name: 'B' });
    expect((await c.next('error')).msg).toMatch(/already seated/);
    expect(tables.get(tid)!.filledCount()).toBe(1);
    c.ws.close();
  });

  it('lets the host remove a player, who cannot come back', async () => {
    const tid = id();
    const host = client();
    const guest = client();
    await Promise.all([host.open, guest.open]);
    host.send({ t: 'join', table: tid, name: 'Host' });
    await host.next('joined');
    guest.send({ t: 'join', table: tid, name: 'Guest' });
    const g = await guest.next('joined');
    guest.send({ t: 'kick', seat: 0 });
    expect((await guest.next('error')).msg).toMatch(/only the host/);
    host.send({ t: 'kick', seat: g.seat });
    expect((await guest.next('closed')).reason).toBe('kicked');
    const again = client();
    await again.open;
    again.send({ t: 'join', table: tid, name: 'Guest', token: g.token });
    expect((await again.next('closed')).reason).toBe('kicked');
    host.ws.close();
    again.ws.close();
  });

  it('frees a lobby seat whose player left, and hands over host', async () => {
    const tid = id();
    const a = client();
    const b = client();
    await Promise.all([a.open, b.open]);
    a.send({ t: 'join', table: tid, name: 'A' });
    await a.next('joined');
    b.send({ t: 'join', table: tid, name: 'B' });
    await b.next('joined');
    a.ws.close(); // the host leaves for good
    await new Promise((r) => setTimeout(r, 400));
    const t = tables.get(tid)!;
    expect(t.filledCount()).toBe(1);
    expect(t.lobby().host).toBe(1);
    b.ws.close();
  });

  it('tells a newcomer a running game is full', async () => {
    const tid = id();
    const t = new Table(tid);
    tables.set(tid, t);
    for (let i = 0; i < 4; i++) t.join(`P${i}`, stub());
    t.start();
    const c = client();
    await c.open;
    c.send({ t: 'join', table: tid, name: 'Late' });
    expect((await c.next('closed')).reason).toBe('full');
    c.ws.close();
    tables.delete(tid);
  });
});

describe('dead connections and idle tables', () => {
  it('drops a connection that stops answering pings', async () => {
    const c = client({ autoPong: false });
    await c.open;
    c.send({ t: 'join', table: id(), name: 'Sleepy' });
    await c.next('joined');
    const code = await Promise.race([c.closed, new Promise<number>((r) => setTimeout(() => r(-1), 2000))]);
    expect(code).not.toBe(-1);
  });

  it('evicts tables nobody is using', () => {
    const t = new Table(id());
    tables.set(t.id, t);
    t.lastActive = Date.now() - 31 * 60_000;
    expect(sweepTables()).toBeGreaterThanOrEqual(1);
    expect(tables.has(t.id)).toBe(false);
  });
});

// ---- re-review of Phase 1 (2026-11-30) ----
const { expireClaims, handEndArmed } = await import('./index.js');

describe('re-review: ghosts and stalls', () => {
  it('a reconnect retires the old socket: it can no longer act for the seat', async () => {
    const tid = id();
    const a = client();
    await a.open;
    a.send({ t: 'join', table: tid, name: 'Host' });
    const j = await a.next('joined');
    const b = client();
    await b.open;
    b.send({ t: 'join', table: tid, name: 'Host', token: j.token }); // same player, new tab
    await b.next('joined');
    expect(await a.closed).toBeGreaterThan(0); // the old socket is closed…
    const t = tables.get(tid)!;
    expect(t.seats[0]!.ws).not.toBeNull();
    b.send({ t: 'addbot' }); // …and the live one still works
    await new Promise((r) => setTimeout(r, 100));
    expect(t.filledCount()).toBe(2);
    b.ws.close();
  });

  it('a claim that times out and ends the hand still arms the result screen', () => {
    // play to any claim window, then make it the last tile: the timed-out
    // passes end the hand (exhaustive draw) from inside expireClaims
    for (let n = 0; n < 60; n++) {
      const t = new Table(`last${n}`);
      t.seed = `f-${n}`;
      for (let i = 0; i < 4; i++) t.join(`P${i}`, stub());
      t.start();
      tables.set(t.id, t);
      for (let k = 0; k < 400; k++) {
        const st = t.engine!.getState();
        if (st.phase !== 'playing') break;
        if (st.hand.sub === 'claim') {
          const w = (t.engine as any).wall;
          w.drawPos = w.liveEnd; // nothing left to draw
          expireClaims(t);
          expect(t.engine!.getState().phase).toBe('hand_end');
          expect(handEndArmed(t)).toBe(true);
          tables.delete(t.id);
          return;
        }
        const s = st.hand.turn;
        const legal = t.engine!.legalActions(s);
        if (legal.some((a) => a.type === 'tsumo')) break;
        t.applyAction(s, legal.find((a) => a.type === 'discard')!);
      }
      tables.delete(t.id);
    }
    throw new Error('no claim window found');
  });

  it('a lobby seat freed only after a full grace period since the LAST drop', () => {
    const t = new Table(id());
    const res = t.join('A', stub())!;
    t.join('B', stub());
    t.disconnect(t.seats[0]!.ws as any);
    t.droppedAt[0] = Date.now() - 100; // dropped a moment ago (a reconnect + re-drop)
    expect(t.freeIfGone(0, res.token, 30_000)).toBe(false);
    t.droppedAt[0] = Date.now() - 31_000;
    expect(t.freeIfGone(0, res.token, 30_000)).toBe(true);
  });

  it('a wifi blip does not make a long-paused game look idle', () => {
    const t = new Table(id());
    tables.set(t.id, t);
    t.join('A', stub());
    t.lastActive = Date.now() - 31 * 60_000; // long think on the result screen
    t.disconnect(t.seats[0]!.ws as any); // then a blip
    expect(sweepTables()).toBe(0);
    expect(tables.has(t.id)).toBe(true);
    tables.delete(t.id);
  });

  it('ignores tokens that are not server-issued UUIDs', () => {
    const j = parseClientMsg(JSON.stringify({ t: 'join', table: 'abc', name: 'x', token: '' }));
    expect(j.ok && j.value.t === 'join' && 'token' in j.value).toBe(false);
  });
});

describe('a seat the server is playing can be taken over mid-game', () => {
  const started = () => {
    const t = new Table(id());
    const me = t.join('Jack', stub())!;
    t.addBot();
    t.addBot();
    t.join('Mia', stub());
    t.start();
    return { t, me };
  };

  it('a late friend takes a bot seat; nobody else gets in once the bots are gone', () => {
    const { t } = started();
    const a = t.join('Late', stub());
    expect(a?.took).toBe(true);
    expect(t.seats[a!.seat]).toMatchObject({ name: 'Late' });
    expect(t.seats[a!.seat]!.isBot).toBeFalsy();
    expect(t.autoSeats()).not.toContain(a!.seat);
    expect(t.join('Later', stub())?.took).toBe(true); // the second bot
    expect(t.join('Too late', stub())).toBeNull(); // full: only humans now
  });

  it('the same player on another device gets their away seat back', () => {
    const { t, me } = started();
    t.join('B1', stub());
    t.join('B2', stub()); // both bots taken
    // Jack's phone died a while ago: the socket is gone
    t.seats[me.seat]!.connected = false;
    t.droppedAt[me.seat] = Date.now() - 60_000;
    expect(t.join('Someone', stub())).toBeNull(); // a different name can't take it
    const back = t.join('jack', stub()); // new browser, no token, same name
    expect(back).toMatchObject({ seat: me.seat, took: true });
    expect(t.isHost(back!.token)).toBe(true); // the host stays host
  });

  it('a second Jack takes a bot seat under a distinct name, never the first one', () => {
    const { t, me } = started(); // bots still free
    const b = t.join('JACK', stub())!;
    expect(b.seat).not.toBe(me.seat);
    expect(t.seats[b.seat]!.name).toBe('JACK 2');
  });

  it("a seat whose player just dropped can't be taken by name; its owner comes back to it", () => {
    const { t, me } = started();
    t.seats[me.seat]!.connected = false;
    t.droppedAt[me.seat] = Date.now(); // a phone gone to sleep this moment
    const imp = t.join('Jack', stub())!; // a tokenless "Jack"
    expect(imp.seat).not.toBe(me.seat); // gets a bot seat instead
    expect(t.join('Jack', stub(), me.token)).toMatchObject({ seat: me.seat }); // the real one, by token
  });

  it('an owner whose seat moved to another device still gets a free bot seat', () => {
    const { t, me } = started();
    t.seats[me.seat]!.connected = false;
    t.droppedAt[me.seat] = Date.now() - 60_000;
    expect(t.join('Jack', stub())).toMatchObject({ seat: me.seat }); // moved
    const back = t.join('Jack', stub(), me.token)!; // the old device wakes up
    expect(back.seat).not.toBe(me.seat);
    expect(back.took).toBe(true);
  });

  it("a connected player's seat is never taken, even when away", () => {
    const { t, me } = started();
    t.join('B1', stub());
    t.join('B2', stub());
    t.setAway(me.seat, true); // timed out, but still connected
    expect(t.join('Jack', stub())).toBeNull();
  });
});
