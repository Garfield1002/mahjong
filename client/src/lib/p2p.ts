/**
 * Playing without a server. The browser that made a table hosts it: it runs the
 * same game code the Node server does (server/src/game.ts), and friends connect
 * to it directly over WebRTC. A public PeerJS broker only introduces the two
 * browsers; the game never passes through it.
 *
 * The host's own seat goes through the same door as everyone else's.
 */
import { writable } from 'svelte/store';
import type { DataConnection, Peer } from 'peerjs';
import type { Table, TableSnapshot } from '@mahjong/server/table';
import { LIMITS } from '@mahjong/shared';

/** what net.ts uses of a WebSocket */
export interface Link {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onclose: (() => void) | null;
  onmessage: ((e: { data: string }) => void) | null;
}
const CONNECTING = 0, OPEN = 1, CLOSED = 3;

/** built for static hosting: no server to talk to */
export const P2P = import.meta.env.VITE_P2P === '1';
/** hosting: can friends reach this table right now? null when this tab isn't the host */
export const reachable = writable<boolean | null>(null);

/** as a guest: why the last try to reach the host failed. 'away': the host's page didn't answer. 'blocked': it did, but no path between the two networks works. 'unsupported': this browser has no direct connections at all. 'tab': nor does it need them, another tab of it hosts the table. 'offline': the broker that introduces us can't be reached */
export const trouble = writable<'away' | 'blocked' | 'unsupported' | 'tab' | 'offline' | null>(null);
/** some in-app browsers, and iPhones in Lockdown Mode, have no WebRTC */
export const canConnect = (): boolean => typeof RTCPeerConnection === 'function' && 'createDataChannel' in RTCPeerConnection.prototype;

/**
 * Finding a path between two browsers. STUN tells each its public address; where
 * that isn't enough (mobile networks, strict routers) only a TURN relay helps.
 * PeerJS's own relays are gone, so a build names one: VITE_TURN=url[,url]|user|password
 */
function ice(): RTCConfiguration {
  const [urls, username, credential] = (import.meta.env.VITE_TURN ?? '').split('|');
  return {
    iceServers: [
      { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
      ...(urls ? [{ urls: urls.split(','), username, credential }] : []),
    ],
  };
}

const peerId = (table: string) => `riichi-table-${table}`;
const hostKey = (table: string) => `mahjong.host.${table}`;
const saveKey = (table: string) => `mahjong.table.${table}`;
/** this browser made the table */
export const claimTable = (table: string) => localStorage.setItem(hostKey(table), '1');

/** silence longer than this is a dead connection (a phone asleep) */
const SILENT_MS = 20_000;
const BEAT_MS = 5000;
/** calls `dead` once nothing was heard for SILENT_MS; time this page itself was frozen doesn't count */
function watch(beat: () => void, dead: () => void): { heard(): void; stop(): void } {
  let last = Date.now(), tick = last;
  const id = setInterval(() => {
    const now = Date.now();
    if (now - tick > 2 * BEAT_MS) last = now;
    tick = now;
    if (now - last > SILENT_MS) dead();
    else beat();
  }, BEAT_MS);
  return { heard: () => (last = Date.now()), stop: () => clearInterval(id) };
}

async function newPeer(id?: string): Promise<Peer> {
  const { Peer } = await import('peerjs');
  // tests bring their own broker
  const [host, port] = (import.meta.env.VITE_BROKER ?? '').split(':');
  const opts = { debug: 0 as const, config: ice(), ...(host ? { host, port: Number(port), path: '/', secure: false } : {}) };
  return id ? new Peer(id, opts) : new Peer(opts);
}

/** Get to a table: in this tab if this browser hosts it, else over the network. */
export function openLink(table: string): Link {
  const link: Link = { readyState: CONNECTING, send() {}, close() {}, onopen: null, onclose: null, onmessage: null };
  let undo = () => {};
  link.close = () => {
    if (link.readyState === CLOSED) return;
    link.readyState = CLOSED;
    undo();
    queueMicrotask(() => link.onclose?.());
  };
  const start = async () => {
    undo = (await hosting(table)) ? await toSelf(table, link) : await toHost(table, link);
    if (link.readyState === CLOSED) undo();
  };
  start().catch(() => link.close());
  return link;
}

// ---- as a guest ----

let me: Peer | null = null;

async function toHost(table: string, link: Link): Promise<() => void> {
  if (!canConnect()) {
    trouble.set(localStorage.getItem(hostKey(table)) ? 'tab' : 'unsupported');
    link.close();
    return () => {};
  }
  if (!me || me.destroyed || me.disconnected) {
    me?.destroy();
    me = await newPeer();
  }
  const peer = me;
  let conn: DataConnection | null = null;
  const fail = () => {
    // introduced, but never met: did the host answer?
    if (link.readyState === CONNECTING) trouble.set(!conn ? 'offline' : conn.peerConnection?.remoteDescription ? 'blocked' : 'away');
    link.close();
  };
  const slow = setTimeout(fail, 15_000);
  const dial = () => {
    if (link.readyState === CLOSED) return;
    conn = peer.connect(peerId(table), { reliable: true });
    conn.on('open', () => {
      if (link.readyState === CLOSED) return;
      clearTimeout(slow);
      trouble.set(null);
      link.send = (d) => void conn!.send(d);
      link.readyState = OPEN;
      link.onopen?.();
    });
    conn.on('data', (d) => {
      life.heard();
      if (typeof d === 'string') link.onmessage?.({ data: d });
    });
    conn.on('close', fail);
    conn.on('error', fail);
  };
  const life = watch(() => link.readyState === OPEN && link.send('{"t":"ping"}'), fail);
  // the broker only matters until we're connected
  const onError = () => link.readyState === CONNECTING && fail();
  peer.on('error', onError);
  if (peer.open) dial();
  else peer.once('open', dial);
  return () => {
    clearTimeout(slow);
    life.stop();
    peer.off('error', onError);
    peer.off('open', dial);
    conn?.close();
  };
}

// ---- as the host ----

let held: Promise<boolean> | null = null;
/** Does this tab host the table? One tab per browser does: a second one joins it like any guest. */
async function hosting(table: string): Promise<boolean> {
  if (!localStorage.getItem(hostKey(table))) return false;
  if (!navigator.locks) return true;
  const take = () =>
    new Promise<boolean>((done) => {
      void navigator.locks.request(hostKey(table), { ifAvailable: true }, (lock) => {
        done(!!lock);
        return lock ? new Promise(() => {}) : undefined; // held for as long as the tab lives
      });
    });
  held ??= (async () => {
    // a reload may still be letting go of it
    for (let i = 0; i < 4; i++) {
      if (await take()) return true;
      await new Promise((r) => setTimeout(r, 300));
    }
    return false;
  })();
  const mine = await held;
  if (!mine) held = null; // that tab may be gone next time
  return mine;
}

type Game = typeof import('@mahjong/server/game');
let running: Promise<Game> | null = null;

async function toSelf(table: string, link: Link): Promise<() => void> {
  const game = await (running ??= run(table));
  const end = game.connect(
    {
      send: (d) => queueMicrotask(() => link.readyState === OPEN && link.onmessage?.({ data: d })),
      close: () => link.close(),
    },
    { only: table },
  );
  trouble.set(null); // the tab that had it is gone
  link.send = (d) => end.message(d);
  if (link.readyState !== CLOSED) {
    link.readyState = OPEN;
    link.onopen?.();
  }
  return () => end.closed();
}

const KEEP_MS = 2 * 24 * 3600_000;

/** open the table in this tab, as it was left if this is a reload, and let friends in */
async function run(table: string): Promise<Game> {
  const game = await import('@mahjong/server/game');
  const { Table } = await import('@mahjong/server/table');
  for (const k of Object.keys(localStorage)) {
    if (!k.startsWith(saveKey(''))) continue;
    try {
      if (Date.now() - JSON.parse(localStorage.getItem(k)!).at > KEEP_MS) throw 0;
    } catch {
      localStorage.removeItem(k);
      localStorage.removeItem(hostKey(k.slice(saveKey('').length)));
    }
  }
  game.configure({
    build: typeof __BUILD__ === 'string' ? __BUILD__ : '',
    store: {
      save(t: Table) {
        try {
          localStorage.setItem(saveKey(t.id), JSON.stringify({ at: Date.now(), table: t.snapshot() }));
        } catch {
          /* storage full or blocked: the table lives in this tab only */
        }
      },
      remove: (id: string) => localStorage.removeItem(saveKey(id)),
    },
  });
  const saved = localStorage.getItem(saveKey(table));
  if (saved) {
    try {
      const t = Table.restore((JSON.parse(saved) as { table: TableSnapshot }).table);
      game.tables.set(table, t);
      game.rearm(t);
    } catch (e) {
      console.error('could not reopen the table', e);
    }
  }
  const others = () => game.tables.get(table)?.seats.some((s) => s && !s.isBot && s.connected && s.token !== localStorage.getItem(`mahjong.token.${table}`));
  // closing this tab closes the table for everyone
  addEventListener('beforeunload', (e) => {
    if (game.tables.get(table)?.started && others()) e.preventDefault();
  });
  // and so does a phone that falls asleep
  const awake = () => document.visibilityState === 'visible' && void navigator.wakeLock?.request('screen').catch(() => {});
  document.addEventListener('visibilitychange', awake);
  awake();
  reachable.set(false);
  if (canConnect()) void listen(table, game);
  return game;
}

/** more than a table's worth of connections is someone else's business */
const MAX_GUESTS = 12;
let guests = 0;

/** be findable by the table's id; when the broker drops us, players already here stay */
async function listen(table: string, game: Game, tries = 0): Promise<void> {
  let peer: Peer | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const retry = () => {
    reachable.set(false);
    if (timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      tries++;
      if (peer && !peer.destroyed) {
        if (peer.disconnected) peer.reconnect();
      } else void listen(table, game, tries);
    }, Math.min(15_000, 1500 * 2 ** Math.min(tries, 4)));
  };
  try {
    peer = await newPeer(peerId(table));
  } catch {
    return retry();
  }
  peer.on('open', () => {
    tries = 0;
    reachable.set(true);
  });
  peer.on('disconnected', retry);
  peer.on('close', retry);
  // most errors are one guest's; these are ours
  peer.on('error', () => (peer!.destroyed || peer!.disconnected) && retry());
  peer.on('connection', (c) => {
    if (guests >= MAX_GUESTS) return c.close();
    guests++;
    let over = false;
    const end = game.connect({ send: (d) => void c.send(d), close: () => setTimeout(() => c.close(), 300) }, { only: table }); // let the last word out
    const gone = () => {
      if (over) return;
      over = true;
      guests--;
      life.stop();
      end.closed();
      c.close();
    };
    const life = watch(() => {}, gone);
    c.on('data', (d) => {
      life.heard();
      if (typeof d === 'string' && d.length <= LIMITS.maxPayload) end.message(d);
    });
    c.on('close', gone);
    c.on('error', gone);
  });
}
