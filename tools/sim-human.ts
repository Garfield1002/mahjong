// Faithful repro of solo play (1 human + 3 bots) over real WebSockets against
// the real server, to catch an orchestration freeze the pure-engine sim misses.
import { WebSocket } from 'ws';
import { createGameServer } from '../server/src/index.js';
import { WS_PATH } from '@mahjong/shared';
import type { ServerMsg, PlayerView } from '@mahjong/shared';

const { server } = createGameServer();
await new Promise<void>((r) => server.listen(0, r));
const port = (server.address() as any).port as number;
const url = `ws://localhost:${port}${WS_PATH}`;

let lastView: PlayerView | null = null;
let lastProgress = Date.now();
let moves = 0;
let token: string | undefined;
let started = false;
const log: string[] = [];

const ws = new WebSocket(url);
const sendMsg = (m: any) => ws.send(JSON.stringify(m));

ws.on('open', () => {
  sendMsg({ t: 'join', table: 'sim', name: 'Human' });
});

function myDiscard(v: PlayerView): void {
  // prefer the drawn tile (tsumogiri), else any legal discard
  const discards = v.legal.filter((a) => a.type === 'discard') as any[];
  if (discards.length === 0) return;
  const self = v.seats.find((s) => s.seat === v.you);
  const drawnId = self?.drawnId;
  const d = discards.find((a) => a.tileId === drawnId) ?? discards[0];
  sendMsg({ t: 'action', action: { type: 'discard', seat: v.you, tileId: d.tileId } });
  moves++;
  lastProgress = Date.now();
}

function act(v: PlayerView): void {
  lastView = v;
  if (v.phase === 'hand_end') {
    sendMsg({ t: 'next' });
    lastProgress = Date.now();
    return;
  }
  if (v.phase === 'game_end') return;
  // claim window: aggressively CALL to exercise pon/chi/kan/ron paths
  if (v.sub === 'claim' && v.claim) {
    const ron = v.legal.find((a) => a.type === 'ron');
    const call = v.legal.find((a) => a.type === 'pon' || a.type === 'chi' || a.type === 'daiminkan');
    const chosen = ron ?? (Math.random() < 0.6 ? call : undefined) ?? v.legal.find((a) => a.type === 'pass');
    if (chosen) {
      sendMsg({ t: 'action', action: chosen });
      log.push(`claim -> ${chosen.type}`);
      lastProgress = Date.now();
    }
    return;
  }
  // my action turn
  if (v.sub === 'action' && v.turn === v.you) {
    const win = v.legal.find((a) => a.type === 'tsumo');
    if (win) { sendMsg({ t: 'action', action: win }); lastProgress = Date.now(); return; }
    const kan = v.legal.find((a) => a.type === 'ankan' || a.type === 'kakan');
    if (kan && Math.random() < 0.5) { sendMsg({ t: 'action', action: kan }); log.push(`turn -> ${kan.type}`); lastProgress = Date.now(); return; }
    // declare riichi when offered
    const rii = v.legal.find((a) => a.type === 'discard' && (a as any).riichi) as any;
    if (rii) {
      sendMsg({ t: 'action', action: { type: 'discard', seat: v.you, tileId: rii.tileId, riichi: true } });
      log.push('turn -> riichi discard');
      lastProgress = Date.now();
      return;
    }
    myDiscard(v);
  }
}

ws.on('message', (data) => {
  const m = JSON.parse(data.toString()) as ServerMsg;
  if (m.t === 'joined') {
    token = m.token;
    sendMsg({ t: 'addbot' });
    sendMsg({ t: 'addbot' });
    sendMsg({ t: 'addbot' });
    return;
  }
  if (m.t === 'lobby') {
    if (!started && m.lobby.players.length === 4) {
      started = true;
      setTimeout(() => sendMsg({ t: 'start' }), 50);
    }
    return;
  }
  if (m.t === 'view') {
    act(m.view);
  }
});

// stall watchdog
const started_at = Date.now();
const iv = setInterval(() => {
  const idle = Date.now() - lastProgress;
  if (lastView?.phase === 'game_end') {
    console.log(`DONE game_end after ${moves} human moves`);
    clearInterval(iv); ws.close(); server.close(); process.exit(0);
  }
  if (idle > 6000) {
    const v = lastView;
    console.log(`STALL: no progress for ${idle}ms after ${moves} human moves`);
    console.log('recent actions:', log.slice(-8).join(' | '));
    console.log('last view:', JSON.stringify({
      phase: v?.phase, sub: v?.sub, turn: v?.turn, you: v?.you,
      kyoku: v?.kyoku,
      myLegal: v?.legal.map((a) => a.type),
      claim: v?.claim ? { from: v.claim.from, kinds: v.claim.kinds } : null,
      discardCounts: v?.seats.map((s) => s.discards.length),
      handCounts: v?.seats.map((s) => s.handCount),
    }, null, 2));
    clearInterval(iv); ws.close(); server.close(); process.exit(1);
  }
  if (Date.now() - started_at > 60000) {
    console.log(`TIMEOUT overall after ${moves} moves, phase=${lastView?.phase}`);
    clearInterval(iv); ws.close(); server.close(); process.exit(2);
  }
}, 500);
