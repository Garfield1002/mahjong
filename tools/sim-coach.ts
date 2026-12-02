// Quality gate for the coach: does following it play at least as well as the
// bot? Seat 0 plays the coach's + Tactics move every time (Coach.action),
// against three bots, over N East-only games; the same seeds are played again
// with a bot in seat 0. Also checks the plan holds steady (announced changes
// per hand) and every route gets suggested.
//   tsx tools/sim-coach.ts [games=200]
// Exits non-zero when the coach plays clearly worse than the bot, or its wins
// aren't worth more than the bot's (it plays for points, not only wins).
import { GameEngine, chooseBotAction, type Action } from '@mahjong/engine';
import { Coach, tuneCoach, type RouteKey } from '../client/src/lib/course/strategy.ts';

const N = Number(process.argv[2] ?? 200);
// TUNE='{"made":0.5,"outsFloor":0.8}' to try other settings
if (process.env.TUNE) tuneCoach(JSON.parse(process.env.TUNE));
// STEP='60,2': step back for value when the wall has 60+ tiles and the hand is 2+ from tenpai
if (process.env.STEP) {
  const [w, b] = process.env.STEP.split(',').map(Number);
  tuneCoach({ stepBack: (wall, best) => (wall >= w! && best >= b! ? 1 : 0) });
}
const BOT_ONLY = !!process.env.BOT_ONLY;
const COACH_ONLY = !!process.env.COACH_ONLY;
// ROTATE=1: the player under test sits in seat i % 4 (no seat advantage); OFFSET: first seed
const ROTATE = !!process.env.ROTATE;
const OFFSET = Number(process.env.OFFSET ?? 0);
const NAMES = ['You', 'Mika', 'Ken', 'Aya'];

interface Stats {
  hands: number;
  wins: number;
  dealIns: number;
  points: number;
  /** points taken by the hands seat 0 won */
  winPoints: number;
  /** sum of squared game results, for the standard error */
  sq: number;
  changes: number;
  routes: Map<RouteKey, number>;
  /** wins whose yaku included the route's own yaku */
  routeWins: Map<RouteKey, number>;
}
const fresh = (): Stats => ({ hands: 0, wins: 0, dealIns: 0, points: 0, winPoints: 0, sq: 0, changes: 0, routes: new Map(), routeWins: new Map() });

function play(seed: string, useCoach: boolean, s: Stats, me = 0): void {
  const eng = GameEngine.newGame(seed, { length: 'tonpuusen' });
  const coach = new Coach();
  let handRoutes = new Set<RouteKey>();
  let lastRoute: { key: RouteKey; yaku?: string } | null = null;
  for (let steps = 0; steps < 6000; steps++) {
    const st = eng.getState();
    if (st.phase === 'game_end') {
      s.points += st.scores[me]! - 25000;
      s.sq += (st.scores[me]! - 25000) ** 2;
      break;
    }
    if (st.phase === 'hand_end') {
      const r = eng.publicView(me, NAMES).lastResult!;
      s.hands++;
      const won = r.wins.find((w) => w.seat === me);
      if (won) {
        s.wins++;
        s.winPoints += r.deltas[me]!;
        if (lastRoute?.yaku && won.score.yaku.some((y) => y.name === lastRoute!.yaku)) {
          s.routeWins.set(lastRoute.key, (s.routeWins.get(lastRoute.key) ?? 0) + 1);
        }
      }
      if (r.wins.some((w) => !w.tsumo && w.from === me)) s.dealIns++;
      for (const k of handRoutes) s.routes.set(k, (s.routes.get(k) ?? 0) + 1);
      handRoutes = new Set();
      lastRoute = null;
      eng.apply({ type: 'advance' });
      continue;
    }
    const seat = st.hand.sub === 'claim' ? eng.pendingClaimants()[0]! : st.hand.turn;
    const v = eng.publicView(seat, NAMES);
    let a: Action | null;
    if (seat === me && useCoach) {
      const before = coach.changes;
      a = coach.action(v);
      s.changes += coach.changes - before;
      if (coach.plan) {
        handRoutes.add(coach.plan.route.key);
        lastRoute = { key: coach.plan.route.key, yaku: coach.plan.route.yaku };
      }
    } else {
      a = chooseBotAction(v);
    }
    eng.apply(a ?? eng.legalActions(seat)[0]!);
  }
}

const bot = fresh();
const coached = fresh();
const t0 = Date.now();
for (let i = 0; i < N; i++) {
  const n = i + OFFSET;
  const me = ROTATE ? n % 4 : 0;
  if (!COACH_ONLY) play(`coach-sim-${n}`, false, bot, me);
  if (!BOT_ONLY) play(`coach-sim-${n}`, true, coached, me);
}
const pct = (n: number, d: number) => (d ? (100 * n) / d : 0);
const row = (name: string, s: Stats) =>
  `${name.padEnd(6)} hands ${String(s.hands).padStart(5)}  win ${pct(s.wins, s.hands).toFixed(1).padStart(5)}%  per win ${Math.round(s.winPoints / Math.max(1, s.wins)).toString().padStart(5)}  deal-in ${pct(s.dealIns, s.hands).toFixed(1).padStart(5)}%  avg/game ${Math.round(s.points / N).toString().padStart(6)}`;
console.log(row('bot', bot));
console.log(row('coach', coached));
console.log(`RAW ${JSON.stringify({ bot: [bot.hands, bot.wins, bot.winPoints, bot.dealIns, bot.points, bot.sq], coach: [coached.hands, coached.wins, coached.winPoints, coached.dealIns, coached.points, coached.sq], n: N })}`);
const perHand = coached.changes / coached.hands;
console.log(`plan changes per hand: ${perHand.toFixed(2)}`);
console.log('routes suggested (hands) / won with the route’s yaku:');
const ALL: RouteKey[] = ['shousangen', 'chinitsu', 'honitsu', 'chiitoi', 'toitoi', 'ittsuu', 'sanshoku', 'junchan', 'chanta', 'yakuhai', 'tanyao', 'noyaku', 'shape', 'riichi'];
for (const k of ALL) console.log(`  ${k.padEnd(11)} ${String(coached.routes.get(k) ?? 0).padStart(5)}  ${String(coached.routeWins.get(k) ?? 0).padStart(4)}`);
console.log(`(${((Date.now() - t0) / 1000).toFixed(0)}s)`);

const fails: string[] = [];
const winGap = pct(bot.wins, bot.hands) - pct(coached.wins, coached.hands);
const dealGap = pct(coached.dealIns, coached.hands) - pct(bot.dealIns, bot.hands);
const ptsGap = (bot.points - coached.points) / N;
if (winGap > 3) fails.push(`win rate ${winGap.toFixed(1)} points below the bot`);
if (dealGap > 2) fails.push(`deal-in rate ${dealGap.toFixed(1)} points above the bot`);
if (ptsGap > 1500) fails.push(`${Math.round(ptsGap)} fewer points a game than the bot`);
// the coach plays for points: its wins must be worth more than the bot's
const perWin = (s: Stats) => s.winPoints / Math.max(1, s.wins);
if (perWin(coached) <= perWin(bot)) fails.push(`wins worth ${Math.round(perWin(coached))} a hand, not more than the bot's ${Math.round(perWin(bot))}`);
if (perHand > 2) fails.push(`${perHand.toFixed(2)} plan changes per hand (want ≤ 2)`);
// little three dragons and the full flush come up about once in thousands of
// hands: their detection is covered by the unit tests instead
const RARE: RouteKey[] = ['shousangen', 'chinitsu'];
const never = ALL.filter((k) => !coached.routes.get(k) && !RARE.includes(k));
if (never.length) fails.push(`never suggested: ${never.join(', ')}`);
if (fails.length) {
  console.log(`\nFAIL\n - ${fails.join('\n - ')}`);
  process.exit(1);
}
console.log('\nALL PASS');
