/** WebSocket client: connection + stores for lobby/view, and action senders. */

import { writable } from 'svelte/store';
import type { PlayerView, LobbyState, Action, ServerMsg } from '@mahjong/shared';

export const conn = writable<'idle' | 'connecting' | 'open' | 'closed'>('idle');
export const lobby = writable<LobbyState | null>(null);
export const view = writable<PlayerView | null>(null);
export const mySeat = writable<number | null>(null);
export const errorMsg = writable<string | null>(null);

let ws: WebSocket | null = null;
let table = '';
let name = '';

const tokenKey = (tbl: string) => `mahjong.token.${tbl}`;

export function connect(tableId: string, playerName: string): void {
  table = tableId;
  name = playerName;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  conn.set('connecting');

  ws.onopen = () => {
    conn.set('open');
    const token = localStorage.getItem(tokenKey(table)) ?? undefined;
    ws!.send(JSON.stringify({ t: 'join', table, name, token }));
  };
  ws.onclose = () => {
    conn.set('closed');
    // auto-reconnect after a short delay (pause-and-resume)
    setTimeout(() => {
      if (ws && ws.readyState === WebSocket.CLOSED) connect(table, name);
    }, 1500);
  };
  ws.onmessage = (e) => handle(JSON.parse(e.data) as ServerMsg);
}

function handle(m: ServerMsg): void {
  switch (m.t) {
    case 'joined':
      mySeat.set(m.seat);
      localStorage.setItem(tokenKey(table), m.token);
      break;
    case 'lobby':
      lobby.set(m.lobby);
      break;
    case 'view':
      view.set(m.view);
      break;
    case 'error':
      errorMsg.set(m.msg);
      setTimeout(() => errorMsg.set(null), 4000);
      break;
  }
}

export function startGame(): void {
  ws?.send(JSON.stringify({ t: 'start' }));
}

export function setRules(rules: Record<string, unknown>): void {
  ws?.send(JSON.stringify({ t: 'rules', rules }));
}

export function sendAction(a: Action): void {
  ws?.send(JSON.stringify({ t: 'action', action: a }));
}

export function sendNext(): void {
  ws?.send(JSON.stringify({ t: 'next' }));
}
