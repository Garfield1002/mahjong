/** WebSocket client: connection + stores for lobby/view, and action senders. */

import { get, writable } from 'svelte/store';
import type { PlayerView, LobbyState, Action, ServerMsg, GameEvent, HandSummary, GameRecord, ClosedMsg, ClockPreset } from '@mahjong/shared';
import { newBucket, takeReact } from '@mahjong/shared';
import { recordGame } from './stats';
import { keepGame, keyOf } from './players';
import { showCutin } from './fx';
import { play } from './sound';
import { openLink, P2P, trouble, type Link } from './p2p';

export const conn = writable<'idle' | 'connecting' | 'open' | 'closed'>('idle');
export const lobby = writable<LobbyState | null>(null);
export const view = writable<PlayerView | null>(null);
export const mySeat = writable<number | null>(null);
export const errorMsg = writable<string | null>(null);
/**
 * Why this table ended for us, if it did: the server restarted for an update,
 * the host removed us, or there was no seat. While set, we stop reconnecting.
 */
export const closed = writable<ClosedMsg['reason'] | null>(null);
/** per seat on the clock: when the free time ends, when the bank ends (local ms) */
export interface LocalClock {
  /** local ms when the free time ends, and when the bank runs out */
  baseEnd: number;
  bankEnd: number;
  /** free time per decision and this hand's starting bank (bars are drawn to scale) */
  full: number;
  total: number;
  /** identifies the decision: a bar restarts only when this changes */
  id: number;
}
export const clocks = writable<Record<number, LocalClock>>({});
/** every finished hand of this game (arrives between hands and at the end) */
export const history = writable<HandSummary[]>([]);
/** the finished game's id in this device's records */
export const gameId = writable<string | null>(null);
/** seats a bot is playing while their player is away */
export const away = writable<number[]>([]);
/** a short notice shown over the lobby (e.g. after the table was reset) */
export const notice = writable<string | null>(null);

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

/** react stamps on the mat right now: one per seat at most (a new one replaces it) */
export interface Reacted {
  id: number;
  seat: number;
  r: number;
}
export const reacts = writable<Reacted[]>([]);
let reactId = 0;
const REACT_SHOW_MS = 2300;

export function showReact(seat: number, r: number): void {
  const k = { id: ++reactId, seat, r };
  reacts.update((list) => [...list.filter((x) => x.seat !== seat), k]);
  setTimeout(() => reacts.update((list) => list.filter((x) => x.id !== k.id)), REACT_SHOW_MS);
}

// the server's rate, mirrored: a react you see go out is one the others get
const myReacts = newBucket();

/** send a react: shown on your side at once; false when over the rate */
export function sendReact(r: number): boolean {
  const seat = get(mySeat);
  if (seat === null || !ws || ws.readyState !== WebSocket.OPEN) return false;
  if (!takeReact(myReacts, Date.now())) return false;
  ws.send(JSON.stringify({ t: 'react', r }));
  showReact(seat, r);
  return true;
}

/** sounds from what changed between two views: a discard landed, my turn began */
function soundsFor(prev: PlayerView | null, next: PlayerView): void {
  if (!prev || next.phase !== 'playing') return;
  const count = (v: PlayerView) => v.seats.reduce((n, s) => n + s.discards.length, 0);
  if (count(next) > count(prev)) play('discard');
  const mine = (v: PlayerView) => v.sub === 'action' && v.turn === v.you;
  if (mine(next) && !mine(prev)) play('tick');
}

function pushEvent(ev: GameEvent): void {
  if (ev.type === 'riichi') {
    // riichi gets the full-screen cut-in instead of a toast
    showCutin(seatName(ev.seat), ev.seat === get(mySeat));
  } else if (ev.type === 'call') {
    play('call');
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
    play('dora');
    pushToast({ tone: 'dora', name: '', word: 'new dora', tile: ev.indicator, side: 'center' });
  }
}

let ws: Link | null = null;
let table = '';
let name = '';

/**
 * The table with a game going on, for an app opened anew without its link (an
 * installed one, after the phone closed it).
 */
const LAST = 'mahjong.last';
const LAST_MS = 3 * 3600_000;
function playing(on: boolean): void {
  try {
    if (on) localStorage.setItem(LAST, JSON.stringify({ id: table, at: Date.now() }));
    else if (JSON.parse(localStorage.getItem(LAST) ?? 'null')?.id === table) localStorage.removeItem(LAST);
  } catch {
    /* no storage */
  }
}
export function lastTable(): string | null {
  try {
    const l = JSON.parse(localStorage.getItem(LAST) ?? 'null');
    return l && Date.now() - l.at < LAST_MS && localStorage.getItem(tokenKey(l.id)) ? l.id : null;
  } catch {
    return null;
  }
}

const tokenKey = (tbl: string) => `mahjong.token.${tbl}`;
const seatKey = (tbl: string) => `mahjong.seat.${tbl}`;
/** consecutive failed reconnects (for backoff and the "unavailable" state) */
let retries = 0;
export const unavailable = writable(false);

export function connect(tableId: string, playerName: string): void {
  table = tableId;
  name = playerName;
  closed.set(null);
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const sock: Link = P2P ? openLink(tableId) : (new WebSocket(`${proto}://${location.host}/ws`) as Link);
  ws = sock;
  conn.set('connecting');

  ws.onopen = () => {
    conn.set('open');
    retries = 0;
    unavailable.set(false);
    const token = localStorage.getItem(tokenKey(table)) ?? undefined;
    const seat = Number(localStorage.getItem(seatKey(table)) ?? NaN);
    ws!.send(JSON.stringify({ t: 'join', table, name, token, ...(seat >= 0 && seat <= 3 ? { seat } : {}) }));
  };
  ws.onclose = () => {
    if (sock !== ws) return; // an old connection this tab already replaced
    conn.set('closed');
    if (get(closed)) return; // the server ended our place: don't knock again
    if (get(trouble) === 'unsupported') return; // it won't be any different next time
    // reconnect with backoff (1.5s, 3s, 6s … capped at 15s); after a few
    // misses, say the server is unavailable rather than "reconnecting" forever
    retries++;
    if (retries >= 4) unavailable.set(true);
    const delay = Math.min(15_000, 1500 * 2 ** Math.min(retries - 1, 4));
    setTimeout(() => {
      if (ws && ws.readyState === WebSocket.CLOSED && !get(closed)) connect(table, name);
    }, delay);
  };
  ws.onmessage = (e) => {
    // a superseded socket of ours (we reconnected): the server may tell it
    // "elsewhere" — that's us, not another tab
    if (sock !== ws) return;
    try {
      handle(JSON.parse(e.data) as ServerMsg);
    } catch (err) {
      console.error('bad server message', err);
    }
  };
}

/** after the table closed under us (update/kick/full): try the same link again */
export function rejoin(): void {
  closed.set(null);
  retries = 0;
  if (ws && ws.readyState !== WebSocket.CLOSED) ws.close();
  connect(table, name);
}

function handle(m: ServerMsg): void {
  switch (m.t) {
    case 'joined':
      // keep the seat first, so a reload below comes back to the same seat
      localStorage.setItem(tokenKey(table), m.token);
      localStorage.setItem(seatKey(table), String(m.seat));
      // a client from an older deploy reloads (once per new build) to pick it up
      if (m.build && typeof __BUILD__ === 'string' && m.build !== __BUILD__ && sessionStorage.getItem('mahjong.reloaded') !== m.build) {
        sessionStorage.setItem('mahjong.reloaded', m.build);
        location.reload();
        return;
      }
      mySeat.set(m.seat);
      // dropped into a running hand: say whose seat this was
      if (m.replaced) pushToast({ tone: 'call', name: m.replaced === name ? 'Your seat' : `${m.replaced}'s seat`, word: 'is yours', side: 'center' }, 4000);
      break;
    case 'lobby':
      // the server forgot our game (restart): drop the frozen table and say so
      if (!m.lobby.started) playing(false);
      if (!m.lobby.started && get(view)) {
        view.set(null);
        notice.set('The table was reset.');
        setTimeout(() => notice.set(null), 6000);
      }
      lobby.set(m.lobby);
      break;
    case 'closed':
      closed.set(m.reason);
      if (m.reason !== 'elsewhere') playing(false);
      // the old table is gone: never show its game or lobby again
      view.set(null);
      lobby.set(null);
      break;
    case 'view': {
      // clocks arrive as "ms left"; turn them into local deadlines so the
      // phone's own clock (however skewed) times the bars
      const now = Date.now();
      clocks.set(
        Object.fromEntries(
          (m.clocks ?? []).map((k) => [
            k.seat,
            { baseEnd: now + k.base, bankEnd: now + k.base + k.bank, full: k.full, total: k.total, id: k.since },
          ]),
        ),
      );
      away.set(m.away ?? []);
      if (m.history) history.set(m.history);
      soundsFor(get(view), m.view);
      playing(m.view.phase !== 'game_end');
      view.set(m.view);
      // a finished game goes into your record on this device (once)
      if (m.view.phase === 'game_end' && m.view.standings && m.history?.length) {
        const { you, standings } = m.view;
        const id = m.ended?.id ?? `${table}:${get(lobby)?.session?.games ?? 0}`;
        const at = m.ended?.seats;
        gameId.set(id);
        // someone who took a seat after the end didn't play it
        if (at && (at[you]?.bot || keyOf(at[you]?.name ?? '') !== keyOf(m.view.seats.find((s) => s.seat === you)?.name ?? ''))) break;
        recordGame(id, you, standings, m.history);
        // and into everyone's ratings (a bot has none)
        if (at) {
          const seats = [...standings].sort((a, b) => a.placement - b.placement).map((s) => ({ name: at[s.seat]?.name ?? '', score: s.score, final: s.finalPoints, ...(at[s.seat]?.bot ? { guest: true } : {}) }));
          keepGame({ id, where: 'online', seats });
        }
      }
      break;
    }
    case 'event':
      pushEvent(m.event);
      break;
    case 'react':
      showReact(m.seat, m.r);
      play('react');
      break;
    case 'record':
      for (const f of waitingRecord.splice(0)) f(m.record);
      break;
    case 'error':
      {
        // each error clears only itself, never a newer one
        const msg = m.msg;
        errorMsg.set(msg);
        setTimeout(() => errorMsg.update((cur) => (cur === msg ? null : cur)), 4000);
      }
      break;
  }
}

const waitingRecord: ((r: GameRecord) => void)[] = [];
/** the finished game, to replay it or keep its log */
export function fetchRecord(): Promise<GameRecord> {
  return new Promise((ok, no) => {
    if (ws?.readyState !== WebSocket.OPEN) return no(new Error('Not connected to the table.'));
    waitingRecord.push(ok);
    ws.send(JSON.stringify({ t: 'record' }));
    setTimeout(() => no(new Error('This game is no longer at the table.')), 10_000);
  });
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

/** take the seat back from the bot */
export function sendBack(): void {
  ws?.send(JSON.stringify({ t: 'back' }));
}

/** after the final standings: ready to play again here, same seats */
export function sendRematch(): void {
  ws?.send(JSON.stringify({ t: 'rematch' }));
}

/** host, before start: the turn clock preset */
export function setClock(preset: ClockPreset): void {
  ws?.send(JSON.stringify({ t: 'clock', preset }));
}

/** host, before start: a learning table (tile labels and a Hint for everyone) */
export function setCoach(on: boolean): void {
  ws?.send(JSON.stringify({ t: 'coach', on }));
}

/** host, any time: lock (or open) the table to newcomers */
export function setLock(on: boolean): void {
  ws?.send(JSON.stringify({ t: 'lock', on }));
}

/** host: remove a player (before the start the seat empties; in a game a bot takes it) */
export function kick(seat: number): void {
  ws?.send(JSON.stringify({ t: 'kick', seat }));
}
