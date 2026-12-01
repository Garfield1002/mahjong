/**
 * Pre-programmed / auto actions (the "keep it fast" layer).
 *
 * Players set toggles and can queue a discard during others' turns; when their
 * turn or claim arrives, the queued/auto action fires instantly. This reacts to
 * each incoming view and sends the appropriate action.
 */

import { writable, get } from 'svelte/store';
import { view, sendAction } from './net';
import type { Action, PlayerView } from '@mahjong/shared';
import { armedClaim, groupOfTile, syncGroups, groups, activeGroup, drawImpact, type Impact } from './groups';

export interface AutoSettings {
  win: boolean; // auto-declare tsumo/ron when available
  passCalls: boolean; // auto-pass pon/chi/kan claim windows
  tsumogiri: boolean; // auto-discard the drawn tile on your turn
}

export const auto = writable<AutoSettings>({ win: false, passCalls: false, tsumogiri: false });
/**
 * Premove queue: tile ids the player pre-selected to discard, in order. Each of
 * their turns plays the first one still playable; the rest wait for later turns.
 */
export const queuedDiscard = writable<number[]>([]);
/** premoves a draw just cancelled (each made a set with the drawn tile) */
export const premoveCanceled = writable<{ drawn: number; items: { premove: number; impact: Impact }[] } | null>(null);

/** add a tile to the end of the premove queue, or take it out if it's queued */
export function togglePremove(id: number): void {
  queuedDiscard.update((q) => (q.includes(id) ? q.filter((x) => x !== id) : [...q, id]));
}

let lastKey = '';

export function installAutoPlay(): void {
  view.subscribe((v) => {
    if (!v) return;
    syncGroups(v); // first, so a drawn tile that joins a group is protected below
    react(v);
  });
  // Settings changes act on the CURRENT state too: switching "auto" on during
  // your own turn discards now, and arming a group's call while that tile is
  // open for claims calls it now — not only on the next server update. (The
  // lastKey dedupe keeps this from double-sending.)
  const again = () => {
    const v = get(view);
    if (v) react(v);
  };
  auto.subscribe(again);
  groups.subscribe(again);
}


/**
 * The same layer for a game played in the browser (the course's app tour): run
 * it on each new view, and it plays premoves, armed calls and auto-modes
 * through `send`.
 */
export function autoPlayLocal(v: PlayerView, send: (a: Action) => void): void {
  react(v, send);
}

/** everything off and empty: no toggle or queue carries from one game to the next */
export function resetAutoPlay(): void {
  lastKey = '';
  auto.set({ win: false, passCalls: false, tsumogiri: false });
  queuedDiscard.set([]);
  premoveCanceled.set(null);
  groups.set([]);
  activeGroup.set(null);
}

function react(v: PlayerView, send: (a: Action) => void = sendAction): void {
  if (v.phase !== 'playing') {
    if (get(queuedDiscard).length) queuedDiscard.set([]);
    // after a result, hand control back to the player: the win/draw screen stays
    // until they tap Next, and auto-modes switch off so nothing plays itself
    const cur = get(auto);
    // only write when something is on: react() also runs on auto changes, so an
    // unconditional set here would re-trigger itself forever
    if (v.phase === 'hand_end' && (cur.win || cur.passCalls || cur.tsumogiri)) {
      auto.set({ win: false, passCalls: false, tsumogiri: false });
    }
    return;
  }
  const a = get(auto);
  const key = `${v.turn}|${v.sub}|${v.wallRemaining}|${v.claim ? v.claim.kinds.join(',') : ''}`;
  if (key === lastKey) return;

  if (v.sub === 'claim' && v.claim) {
    const hasRon = v.claim.kinds.includes('ron');
    const armed = armedClaim(v);
    if (hasRon && a.win) {
      lastKey = key;
      send({ type: 'ron', seat: v.you });
    } else if (armed && !hasRon) {
      // a group the player armed: pon/chi it the instant it's discarded. (If a
      // ron is on offer and auto-win is off, leave the choice to the player.)
      lastKey = key;
      send(armed);
    } else if (!hasRon && a.passCalls) {
      lastKey = key;
      send({ type: 'pass', seat: v.you });
    }
    return;
  }

  if (v.sub === 'action' && v.turn === v.you) {
    if (a.win) {
      const tsumo = v.legal.find((x) => x.type === 'tsumo');
      if (tsumo) {
        lastKey = key;
        send(tsumo);
        return;
      }
    }
    const me = v.seats.find((s) => s.seat === v.you);
    const hand = me?.hand ?? [];
    // drop queued tiles that left the hand (discarded by hand, called away)
    let q = get(queuedDiscard).filter((id) => hand.some((t) => t.id === id));
    // premoves were decided before this draw: any the draw makes a set with
    // (pair / triplet / possible run) are stale — cancel those
    const dr = hand.find((t) => t.id === me?.drawnId);
    const canceled: { premove: number; impact: Impact }[] = [];
    if (dr) {
      q = q.filter((id) => {
        const pm = hand.find((t) => t.id === id)!;
        const rest = hand.filter((t) => t.id !== pm.id && t.id !== dr.id).map((t) => t.kind);
        const impact = drawImpact(pm.kind, dr.kind, rest);
        if (impact) canceled.push({ premove: pm.kind, impact });
        return !impact;
      });
    }
    if (canceled.length) premoveCanceled.set({ drawn: dr!.kind, items: canceled });
    // play the first queued tile that's still playable; the rest stay queued
    const next = q.find((id) => !groupOfTile(id) && v.legal.some((x) => x.type === 'discard' && (x as any).tileId === id));
    if (next != null) {
      lastKey = key;
      queuedDiscard.set(q.filter((id) => id !== next));
      send({ type: 'discard', seat: v.you, tileId: next });
      return;
    }
    if (q.length !== get(queuedDiscard).length) queuedDiscard.set(q);
    // the draw changed the plan and nothing queued is left to play: the player
    // decides this turn (no auto-discard of any kind)
    if (canceled.length) {
      lastKey = key;
      return;
    }
    if (a.tsumogiri) {
      const self = v.seats.find((s) => s.seat === v.you);
      // a drawn tile that slid into a group is being kept: never auto-discard it
      if (self?.drawnId != null && !groupOfTile(self.drawnId)) {
        lastKey = key;
        send({ type: 'discard', seat: v.you, tileId: self.drawnId });
      }
    }
  }
}
