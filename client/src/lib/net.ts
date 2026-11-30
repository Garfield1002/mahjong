/** WebSocket client: connection + stores for lobby/view, and action senders. */

import { get, writable } from 'svelte/store';
import type { PlayerView, LobbyState, Action, ServerMsg, GameEvent } from '@mahjong/shared';
import { showCutin } from './fx';

export const conn = writable<'idle' | 'connecting' | 'open' | 'closed'>('idle');
export const lobby = writable<LobbyState | null>(null);
export const view = writable<PlayerView | null>(null);
export const mySeat = writable<number | null>(null);
export const errorMsg = writable<string | null>(null);

/** Brief activity-feed callouts: "Mika riichi", "Ken pon", "new dora". */
export interface Toast {
  id: number;
  tone: 'call' | 'riichi' | 'dora';
  text: string;
  tile?: number;
}
export const toasts = writable<Toast[]>([]);
let toastId = 0;

const seatName = (seat: number): string =>
  get(view)?.seats.find((s) => s.seat === seat)?.name ?? `Seat ${seat + 1}`;

const CALL_LABEL: Record<string, string> = {
  pon: 'pon',
  chi: 'chi',
  daiminkan: 'kan',
  ankan: 'kan',
  kakan: 'kan',
};

function pushEvent(ev: GameEvent): void {
  let t: Toast | null = null;
  if (ev.type === 'riichi') {
    // riichi gets the full-screen cut-in instead of a toast
    showCutin(seatName(ev.seat), ev.seat === get(mySeat));
    return;
  } else if (ev.type === 'call') {
    t = {
      id: ++toastId,
      tone: 'call',
      text: `${seatName(ev.seat)} · ${CALL_LABEL[ev.kind] ?? ev.kind}`,
      tile: ev.tile?.kind,
    };
  } else if (ev.type === 'dora') {
    t = { id: ++toastId, tone: 'dora', text: 'new dora', tile: ev.indicator };
  }
  if (!t) return;
  const toast = t;
  toasts.update((list) => [...list, toast].slice(-4));
  setTimeout(() => toasts.update((list) => list.filter((x) => x.id !== toast.id)), 2000);
}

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
    case 'event':
      pushEvent(m.event);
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

export function addBot(): void {
  ws?.send(JSON.stringify({ t: 'addbot' }));
}
