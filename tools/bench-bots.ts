// Benchmark the bot against the old random policy (and itself), straight on the
// engine. Usage: tsx tools/bench-bots.ts [games] [mode]
//   mode "vs-random": seat 0 smart, seats 1-3 random (default)
//   mode "all-smart": every seat smart (crash / stall check + hand stats)
import { GameEngine, DEFAULT_RULES, chooseBotAction, type Action } from '@mahjong/engine';

const rnd = (n: number) => Math.floor(Math.random() * n);
function randomPolicy(legal: Action[]): Action | null {
  if (!legal.length) return null;
  const win = legal.find((a) => a.type === 'tsumo' || a.type === 'ron');
  if (win) return win;
  const pass = legal.find((a) => a.type === 'pass');
  if (pass) {
    const calls = legal.filter((a) => a.type === 'pon' || a.type === 'chi' || a.type === 'daiminkan');
    return calls.length && Math.random() < 0.2 ? calls[rnd(calls.length)]! : pass;
  }
  const ds = legal.filter((a) => a.type === 'discard') as Extract<Action, { type: 'discard' }>[];
  if (ds.length) { const d = ds[rnd(ds.length)]!; return { type: 'discard', seat: d.seat, tileId: d.tileId }; }
  return legal[rnd(legal.length)]!;
}

const N = Number(process.argv[2] ?? 100);
const mode = process.argv[3] ?? 'vs-random';
const smart = (seat: number) => mode === 'all-smart' || seat === 0;

const st = { hands: 0, wins: [0, 0, 0, 0], dealIns: [0, 0, 0, 0], riichi: [0, 0, 0, 0], calls: [0, 0, 0, 0], places: [0, 0, 0, 0], points: [0, 0, 0, 0], fails: 0, ms: 0, decisions: 0 };

for (let g = 0; g < N; g++) {
  const eng = GameEngine.newGame(`bench-${g}`, DEFAULT_RULES);
  let steps = 0;
  try {
    while (steps++ < 6000) {
      const s = eng.getState();
      if (s.phase === 'game_end') break;
      if (s.phase === 'hand_end') {
        const r = s.lastResult!;
        st.hands++;
        for (const w of r.wins) {
          st.wins[w.seat]!++;
          if (!w.tsumo) st.dealIns[w.from]!++;
        }
        eng.apply({ type: 'advance' });
        continue;
      }
      const seat = s.hand.sub === 'claim' ? eng.pendingClaimants()[0]! : s.hand.turn;
      let act: Action | null;
      if (smart(seat)) {
        const t0 = performance.now();
        act = chooseBotAction(eng.publicView(seat));
        st.ms += performance.now() - t0;
        st.decisions++;
      } else act = randomPolicy(eng.legalActions(seat));
      if (!act) throw new Error(`no action for seat ${seat}`);
      if (act.type === 'discard' && act.riichi) st.riichi[seat]!++;
      if (act.type === 'pon' || act.type === 'chi') st.calls[seat]!++;
      eng.apply(act);
    }
    if (steps >= 6000) throw new Error('stalled');
    for (const p of eng.getState().standings!) {
      st.places[p.seat]! += p.placement;
      st.points[p.seat]! += p.finalPoints;
    }
  } catch (e) {
    st.fails++;
    if (st.fails <= 3) console.log(`game ${g}:`, (e as Error).message);
  }
}
const ok = N - st.fails;
const f = (x: number, d = 1) => x.toFixed(d);
console.log(`${mode}: ${ok}/${N} games ok, ${st.hands} hands, ${f(st.ms / Math.max(1, st.decisions), 2)} ms/decision`);
for (let s = 0; s < 4; s++) {
  console.log(
    `seat ${s} ${smart(s) ? 'smart ' : 'random'}  win ${f((100 * st.wins[s]!) / st.hands)}%  deal-in ${f((100 * st.dealIns[s]!) / st.hands)}%  riichi ${st.riichi[s]}  calls ${st.calls[s]}  avg place ${f(st.places[s]! / ok, 2)}  avg pts ${f(st.points[s]! / ok)}`,
  );
}
