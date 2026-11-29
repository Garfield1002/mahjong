import { describe, it, expect } from 'vitest';
import { createGameServer } from './index.js';
import type { PlayerView, Standing } from '@mahjong/engine';

function listen(): Promise<{ url: string; close: () => void }> {
  const { server } = createGameServer();
  return new Promise((res) => {
    server.listen(0, () => {
      const addr = server.address() as { port: number };
      res({ url: `ws://localhost:${addr.port}/ws`, close: () => server.close() });
    });
  });
}

interface Bot {
  ws: WebSocket;
  seat: number;
  lastKey: string;
}

/** 4 bots join, start, and greedily play a full game over the wire. */
function playOneGame(url: string): Promise<Standing[]> {
  return new Promise((resolve, reject) => {
    const bots: Bot[] = [];
    let joined = 0;
    let started = false;
    let finished = false;

    const send = (ws: WebSocket, obj: unknown) => ws.send(JSON.stringify(obj));

    const act = (bot: Bot, view: PlayerView) => {
      if (finished) return;
      if (view.phase === 'game_end' && view.standings) {
        finished = true;
        resolve(view.standings);
        for (const b of bots) b.ws.close();
        return;
      }
      if (view.phase === 'hand_end') {
        send(bot.ws, { t: 'next' });
        return;
      }
      if (view.phase !== 'playing') return;
      const key = `${view.turn}|${view.sub}|${view.wallRemaining}|${view.claim ? view.claim.kinds.join(',') : ''}`;
      if (key === bot.lastKey) return;
      bot.lastKey = key;

      if (view.sub === 'action' && view.turn === bot.seat) {
        const tsumo = view.legal.find((a) => a.type === 'tsumo');
        if (tsumo) return send(bot.ws, { t: 'action', action: tsumo });
        const disc = view.legal.find((a) => a.type === 'discard');
        if (disc) send(bot.ws, { t: 'action', action: disc });
      } else if (view.sub === 'claim' && view.claim) {
        const action = view.claim.kinds.includes('ron')
          ? { type: 'ron', seat: bot.seat }
          : { type: 'pass', seat: bot.seat };
        send(bot.ws, { t: 'action', action });
      }
    };

    for (let i = 0; i < 4; i++) {
      const ws = new WebSocket(url);
      const bot: Bot = { ws, seat: -1, lastKey: '' };
      bots.push(bot);
      ws.onopen = () => send(ws, { t: 'join', table: 'e2e', name: `Bot${i}` });
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data as string);
        if (m.t === 'joined') {
          bot.seat = m.seat;
          if (++joined === 4 && !started) {
            started = true;
            send(bots[0]!.ws, { t: 'start' });
          }
        } else if (m.t === 'view') {
          act(bot, m.view);
        }
      };
      ws.onerror = () => reject(new Error('ws error'));
    }
  });
}

describe('server e2e', () => {
  it('runs a full 4-player game over WebSockets to a finish', async () => {
    const { url, close } = await listen();
    try {
      const standings = await playOneGame(url);
      expect(standings).toHaveLength(4);
      expect(standings.map((s) => s.placement)).toEqual([1, 2, 3, 4]);
      expect(new Set(standings.map((s) => s.seat)).size).toBe(4);
      // scores conserve to the 100000 starting total
      const total = standings.reduce((a, s) => a + s.score, 0);
      expect(total).toBe(100000);
    } finally {
      close();
    }
  }, 60000);
});
