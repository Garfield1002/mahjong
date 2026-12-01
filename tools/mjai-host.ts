// Seat an external mjai bot at an engine game; the other three seats are the
// built-in bot. The bot runs as a child process speaking mjai over stdio: each
// line we send is a JSON array of new events (as that seat sees them), and
// after each batch the bot answers one JSON action ({"type":"none"} to pass).
//
//   npx tsx tools/mjai-host.ts [--seat 0] [--seed s] [--east] -- <bot command...>
//   npx tsx tools/mjai-host.ts -- node tools/mjai-tsumogiri-bot.mjs
//
// Prints the final standings; exits non-zero if the bot sent an illegal move.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { GameEngine, chooseBotAction, mjaiRecorder, mjaiForSeat, mjaiToAction, type Action, type MjaiEvent } from '../engine/src/index.ts';

const argv = process.argv.slice(2);
const dd = argv.indexOf('--');
const opts = argv.slice(0, dd < 0 ? argv.length : dd);
const cmd = dd < 0 ? [] : argv.slice(dd + 1);
const opt = (k: string, d: string) => (opts.includes(k) ? opts[opts.indexOf(k) + 1]! : d);
const seat = Number(opt('--seat', '0'));
const seed = opt('--seed', `mjai-host-${Date.now()}`);
if (!cmd.length) {
  console.error('usage: tsx tools/mjai-host.ts [--seat N] [--seed S] [--east] -- <bot command>');
  process.exit(2);
}

const bot = spawn(cmd[0]!, cmd.slice(1), { stdio: ['pipe', 'pipe', 'inherit'] });
const lines = createInterface({ input: bot.stdout! });
const replies: string[] = [];
let wake: (() => void) | null = null;
lines.on('line', (l) => { replies.push(l); wake?.(); });
const reply = async (): Promise<MjaiEvent> => {
  while (!replies.length) await new Promise<void>((r) => (wake = r));
  return JSON.parse(replies.shift()!) as MjaiEvent;
};

const eng = GameEngine.newGame(seed, { length: opts.includes('--east') ? 'tonpuusen' : 'hanchan' });
const rec = mjaiRecorder(eng, [0, 1, 2, 3].map((i) => (i === seat ? 'mjai' : `Bot ${i + 1}`)));
let sent = 0;
/** a riichi we already echoed to the bot: skip the recorder's copy of it */
let echoed = false;
/** send the bot what it hasn't seen yet (or `extra`) and read its answer */
async function ask(extra?: MjaiEvent[]): Promise<MjaiEvent> {
  let fresh = extra ?? mjaiForSeat(rec.events.slice(sent), seat);
  if (!extra) {
    sent = rec.events.length;
    if (echoed) {
      const i = fresh.findIndex((e) => e.type === 'reach' && e.actor === seat);
      if (i >= 0) { fresh = fresh.filter((_, j) => j !== i); echoed = false; }
    }
  }
  bot.stdin!.write(JSON.stringify(fresh) + '\n');
  return reply();
}

let moves = 0;
while (eng.getState().phase !== 'game_end') {
  const s = eng.getState();
  if (s.phase === 'hand_end') { rec.apply({ type: 'advance' }); continue; }
  const who = s.hand.sub === 'claim' ? eng.pendingClaimants() : [s.hand.turn];
  const actor = who.includes(seat) ? seat : who[0]!;
  const view = eng.publicView(actor);
  let a: Action;
  if (actor === seat) {
    let r = await ask();
    let move = mjaiToAction(r, view);
    if (move === 'reach') {
      // echo the declaration, as mjai servers do; the bot then names its discard
      r = await ask([{ type: 'reach', actor: seat }]);
      echoed = true;
      move = mjaiToAction(r, view, true);
    }
    a = move as Action;
    moves++;
  } else {
    a = chooseBotAction(view)!;
  }
  rec.apply(a);
}
bot.stdin!.write(JSON.stringify(mjaiForSeat(rec.events.slice(sent), seat).filter((e) => !(echoed && e.type === 'reach' && e.actor === seat))) + '\n');
bot.stdin!.end();
console.log(JSON.stringify({ seed, seat, botMoves: moves, standings: eng.getState().standings }));
process.exit(0);
