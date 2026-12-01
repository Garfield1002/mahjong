import { describe, it, expect } from 'vitest';
import { Table } from './table.js';
import { parseClientMsg } from './validate.js';
import { takeReact, newBucket, REACT_BURST, REACT_EVERY_MS } from '@mahjong/shared';
import type { ServerMsg } from '@mahjong/shared';

const stub = () => ({ sent: [] as ServerMsg[], send(s: string) { this.sent.push(JSON.parse(s)); } });
const reactsTo = (w: ReturnType<typeof stub>) => w.sent.filter((m) => m.t === 'react');

function started() {
  const t = new Table('reacts');
  const ws = [stub(), stub(), stub(), stub()];
  ws.forEach((w, i) => t.join(`P${i + 1}`, w as never));
  t.start();
  return { t, ws };
}

/** play first-legal discards until a claim window opens */
function toClaimWindow(t: Table): boolean {
  for (let n = 0; n < 200; n++) {
    const st = t.engine!.getState();
    if (st.phase !== 'playing') return false;
    if (st.hand.sub === 'claim') return true;
    const seat = st.hand.turn;
    const a = t.engine!.legalActions(seat).find((x) => x.type === 'discard');
    if (!a || t.applyAction(seat, a)) return false;
  }
  return false;
}

describe('reacts', () => {
  it('parses only a known react', () => {
    expect(parseClientMsg('{"t":"react","r":0}')).toEqual({ ok: true, value: { t: 'react', r: 0 } });
    expect(parseClientMsg('{"t":"react","r":3}').ok).toBe(true);
    for (const r of ['4', '-1', '1.5', '"clap"', 'null']) expect(parseClientMsg(`{"t":"react","r":${r}}`).ok).toBe(false);
  });

  it('allows a burst, then one per interval', () => {
    const b = newBucket(0);
    for (let i = 0; i < REACT_BURST; i++) expect(takeReact(b, 0)).toBe(true);
    expect(takeReact(b, 10)).toBe(false);
    expect(takeReact(b, REACT_EVERY_MS - 100)).toBe(false);
    expect(takeReact(b, REACT_EVERY_MS + 20)).toBe(true);
    expect(takeReact(b, REACT_EVERY_MS + 40)).toBe(false);
  });

  it('goes to the other three seats, never back to the sender', () => {
    const { t, ws } = started();
    expect(t.react(1, 2, 1000)).toBe('sent');
    expect(reactsTo(ws[1]!)).toEqual([]);
    for (const i of [0, 2, 3]) expect(reactsTo(ws[i]!)).toEqual([{ t: 'react', seat: 1, r: 2 }]);
  });

  it('drops reacts over the rate', () => {
    const { t, ws } = started();
    const out = [0, 1, 2, 3, 4].map(() => t.react(0, 1, 5000));
    expect(out).toEqual(['sent', 'sent', 'sent', 'dropped', 'dropped']);
    expect(reactsTo(ws[2]!)).toHaveLength(3);
  });

  it('is ignored before the game starts', () => {
    const t = new Table('lobby');
    const w = [stub(), stub()];
    w.forEach((x, i) => t.join(`P${i}`, x as never));
    expect(t.react(0, 0)).toBe('dropped');
    expect(reactsTo(w[1]!)).toEqual([]);
  });

  it('holds every react during a claim window and releases it after', () => {
    // find a seed whose opening discards offer a call
    let found = false;
    for (let k = 0; k < 40 && !found; k++) {
      const { t, ws } = started();
      t.seed = `react-${k}`;
      t.start();
      if (!toClaimWindow(t)) continue;
      found = true;
      const before = ws.map((w) => reactsTo(w).length);
      expect(t.react(0, 0, 1e6)).toBe('held');
      expect(t.react(2, 3, 1e6)).toBe('held');
      t.flushReacts(); // still in the window: nothing goes out
      expect(ws.map((w) => reactsTo(w).length)).toEqual(before);
      t.autoPassClaims();
      t.flushReacts();
      expect(reactsTo(ws[1]!).slice(before[1])).toEqual([{ t: 'react', seat: 0, r: 0 }, { t: 'react', seat: 2, r: 3 }]);
      expect(reactsTo(ws[0]!).slice(before[0])).toEqual([{ t: 'react', seat: 2, r: 3 }]);
      expect(t.heldReacts).toEqual([]);
    }
    expect(found).toBe(true);
  });
});
