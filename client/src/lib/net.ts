/** WebSocket client: connection + stores for lobby/view, and action senders. */

import { get, writable } from 'svelte/store';
import type { PlayerView, LobbyState, Action, ServerMsg, GameEvent } from '@mahjong/shared';
import { showCutin } from './fx';

export const conn = writable<'idle' | 'connecting' | 'open' | 'closed'>('idle');
export const lobby = writable<LobbyState | null>(null);
export const view = writable<PlayerView | null>(null);
export const mySeat = writable<number | null>(null);
export const errorMsg = writable<string | null>(null);

/** Brief callouts on the table: "Ken 碰", a new dora. */
export interface Toast {
  id: number;
  tone: 'call' | 'dora';
  /** who did it ('' for table events like a new dora) */
  name: string;
  /** what happened, in English (pon / chi / kan / new dora) */
  word: string;
  /** the same as a brushed kanji (碰 吃 槓), when there is one */
  kana?: string;
  tile?: number;
  /** where the banner appears: by the caller's seat, or mid-table */
  side: 'you' | 'right' | 'top' | 'left' | 'center';
}
export const toasts = writable<Toast[]>([]);
let toastId = 0;

const seatName = (seat: number): string =>
  get(view)?.seats.find((s) => s.seat === seat)?.name ?? `Seat ${seat + 1}`;

const CALL: Record<string, [string, string]> = {
  pon: ['pon', '碰'],
  chi: ['chi', '吃'],
  daiminkan: ['kan', '槓'],
  ankan: ['kan', '槓'],
  kakan: ['kan', '槓'],
};
const SIDES = ['you', 'right', 'top', 'left'] as const;

export function pushToast(t: Omit<Toast, 'id'>, ms = 2300): void {
  const toast = { ...t, id: ++toastId };
  toasts.update((list) => [...list, toast].slice(-4));
  setTimeout(() => toasts.update((list) => list.filter((x) => x.id !== toast.id)), ms);
}

function pushEvent(ev: GameEvent): void {
  if (ev.type === 'riichi') {
    // riichi gets the full-screen cut-in instead of a toast
    showCutin(seatName(ev.seat), ev.seat === get(mySeat));
  } else if (ev.type === 'call') {
    const [word, kana] = CALL[ev.kind] ?? [ev.kind, undefined];
    const me = get(mySeat) ?? 0;
    pushToast({
      tone: 'call',
      name: seatName(ev.seat),
      word,
      kana,
      tile: ev.tile?.kind,
      side: SIDES[(ev.seat - me + 4) % 4]!,
    });
  } else if (ev.type === 'dora') {
    pushToast({ tone: 'dora', name: '', word: 'new dora', tile: ev.indicator, side: 'center' });
  }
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
