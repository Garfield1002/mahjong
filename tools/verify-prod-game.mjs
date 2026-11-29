// 4 WebSocket clients play a full game against the LIVE production server process.
const WS = process.argv[2] || 'ws://localhost:8911/ws';

function play() {
  return new Promise((resolve, reject) => {
    const bots = [];
    let joined = 0, started = false, done = false;
    const t0 = Date.now();
    const send = (ws, o) => ws.send(JSON.stringify(o));
    const act = (bot, v) => {
      if (done) return;
      if (v.phase === 'game_end' && v.standings) { done = true; resolve({ standings: v.standings, ms: Date.now() - t0 }); bots.forEach((b) => b.ws.close()); return; }
      if (v.phase === 'hand_end') { send(bot.ws, { t: 'next' }); return; }
      if (v.phase !== 'playing') return;
      const key = `${v.turn}|${v.sub}|${v.wallRemaining}|${v.claim ? v.claim.kinds.join(',') : ''}`;
      if (key === bot.key) return; bot.key = key;
      if (v.sub === 'action' && v.turn === bot.seat) {
        const ts = v.legal.find((a) => a.type === 'tsumo'); if (ts) return send(bot.ws, { t: 'action', action: ts });
        const d = v.legal.find((a) => a.type === 'discard'); if (d) send(bot.ws, { t: 'action', action: d });
      } else if (v.sub === 'claim' && v.claim) {
        send(bot.ws, { t: 'action', action: v.claim.kinds.includes('ron') ? { type: 'ron', seat: bot.seat } : { type: 'pass', seat: bot.seat } });
      }
    };
    for (let i = 0; i < 4; i++) {
      const ws = new WebSocket(WS);
      const bot = { ws, seat: -1, key: '' }; bots.push(bot);
      ws.onopen = () => send(ws, { t: 'join', table: 'prodgame', name: `Bot${i}` });
      ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === 'joined') { bot.seat = m.seat; if (++joined === 4 && !started) { started = true; send(bots[0].ws, { t: 'start' }); } } else if (m.t === 'view') act(bot, m.view); };
      ws.onerror = () => reject(new Error('ws error'));
    }
    setTimeout(() => !done && reject(new Error('timeout')), 90000);
  });
}

const { standings, ms } = await play();
const total = standings.reduce((a, s) => a + s.score, 0);
console.log('game finished in', ms, 'ms');
console.log('placements:', standings.map((s) => `${s.placement}:seat${s.seat} ${s.score}`).join('  '));
console.log('scores conserve to 100000:', total === 100000);
process.exit(total === 100000 && standings.length === 4 ? 0 : 1);
