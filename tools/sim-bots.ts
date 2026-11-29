// Reproduce the "freeze" by driving all four seats with the server's bot logic
// against the real engine, catching thrown actions and deadlocks.
import { GameEngine, DEFAULT_RULES, type Action } from '@mahjong/engine';

const rnd = (n: number) => Math.floor(Math.random() * n);

function pickBotAction(legal: Action[]): Action | null {
  if (legal.length === 0) return null;
  const win = legal.find((a) => a.type === 'tsumo' || a.type === 'ron');
  if (win) return win;
  const pass = legal.find((a) => a.type === 'pass');
  if (pass) {
    const calls = legal.filter((a) => a.type === 'pon' || a.type === 'chi' || a.type === 'daiminkan');
    return calls.length > 0 && Math.random() < 0.2 ? calls[rnd(calls.length)]! : pass;
  }
  const discards = legal.filter((a) => a.type === 'discard');
  if (discards.length > 0) {
    const d = discards[rnd(discards.length)]! as Extract<Action, { type: 'discard' }>;
    return { type: 'discard', seat: d.seat, tileId: d.tileId };
  }
  return legal[rnd(legal.length)]!;
}

function runGame(seed: string): { ok: boolean; why?: string; detail?: any } {
  const eng = GameEngine.newGame(seed, DEFAULT_RULES);
  let steps = 0;
  const MAX = 4000;
  while (steps++ < MAX) {
    const st = eng.getState();
    if (st.phase === 'game_end') return { ok: true };
    if (st.phase === 'hand_end') {
      try { eng.apply({ type: 'advance' }); } catch (e) {
        return { ok: false, why: 'advance threw', detail: (e as Error).message };
      }
      continue;
    }
    // playing
    if (st.hand.sub === 'claim') {
      const claimants = eng.pendingClaimants();
      if (claimants.length === 0) return { ok: false, why: 'claim sub but no claimants (deadlock)', detail: { kyoku: st.kyoku } };
      const seat = claimants[0]!;
      const legal = eng.legalActions(seat);
      const act = pickBotAction(legal);
      if (!act) return { ok: false, why: 'claimant has no legal action (deadlock)', detail: { seat, legal } };
      try { eng.apply(act); } catch (e) {
        return { ok: false, why: 'claim action threw', detail: { act, msg: (e as Error).message, legalTypes: legal.map((l) => l.type) } };
      }
      continue;
    }
    // action
    const seat = st.hand.turn;
    const legal = eng.legalActions(seat);
    const act = pickBotAction(legal);
    if (!act) return { ok: false, why: 'turn seat has no legal action (deadlock)', detail: { seat, discards: st.hand.discards?.map((d:any)=>d.length) } };
    try { eng.apply(act); } catch (e) {
      return { ok: false, why: 'action threw', detail: { act, msg: (e as Error).message, legalTypes: legal.map((l) => l.type) } };
    }
  }
  return { ok: false, why: 'exceeded MAX steps (likely loop)', detail: {} };
}

let fails = 0;
const seen = new Map<string, number>();
const N = Number(process.argv[2] ?? 400);
for (let i = 0; i < N; i++) {
  const seed = `sim-${i}`;
  const r = runGame(seed);
  if (!r.ok) {
    fails++;
    const key = r.why ?? 'unknown';
    seen.set(key, (seen.get(key) ?? 0) + 1);
    if (seen.get(key)! <= 2) {
      console.log(`FAIL seed=${seed}: ${r.why}`, JSON.stringify(r.detail));
    }
  }
}
console.log(`\n${fails}/${N} games failed`);
for (const [k, v] of seen) console.log(`  ${v}x  ${k}`);
