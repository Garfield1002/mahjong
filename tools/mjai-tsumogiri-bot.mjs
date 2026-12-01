// The smallest mjai bot: throws every draw straight back, never calls.
// A stand-in for Mortal when testing tools/mjai-host.ts.
import { createInterface } from 'node:readline';

let me = 0;
for await (const line of createInterface({ input: process.stdin })) {
  const events = JSON.parse(line);
  for (const e of events) if (e.type === 'start_game') me = e.id;
  const last = events.at(-1);
  // our own draw: discard it; anything else: pass
  const answer = last?.type === 'tsumo' && last.actor === me ? { type: 'dahai', actor: me, pai: last.pai, tsumogiri: true } : { type: 'none' };
  process.stdout.write(JSON.stringify(answer) + '\n');
}
