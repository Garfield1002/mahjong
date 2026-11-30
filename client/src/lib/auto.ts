/**
 * Pre-programmed / auto actions (the "keep it fast" layer).
 *
 * Players set toggles and can queue a discard during others' turns; when their
 * turn or claim arrives, the queued/auto action fires instantly. This reacts to
 * each incoming view and sends the appropriate action.
 */

import { writable, get } from 'svelte/store';
import { view, sendAction } from './net';
import type { PlayerView } from '@mahjong/shared';
import { armedClaim, groupOfTile, syncGroups, groups, drawImpact, type Impact } from './groups';

export interface AutoSettings {
  win: boolean; // auto-declare tsumo/ron when available
  passCalls: boolean; // auto-pass pon/chi/kan claim windows
  tsumogiri: boolean; // auto-discard the drawn tile on your turn
}

export const auto = writable<AutoSettings>({ win: false, passCalls: false, tsumogiri: false });
/** tile id the player has pre-selected to discard on their next turn */
export const queuedDiscard = writable<number | null>(null);
/** set when a draw made a set with the premove tile, so the premove was dropped */
export const premoveCanceled = writable<{ premove: number; drawn: number; impact: Impact } | null>(null);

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

function react(v: PlayerView): void {
  if (v.phase !== 'playing') {
    queuedDiscard.set(null);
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
      sendAction({ type: 'ron', seat: v.you });
    } else if (armed && !hasRon) {
      // a group the player armed: pon/chi it the instant it's discarded. (If a
      // ron is on offer and auto-win is off, leave the choice to the player.)
      lastKey = key;
      sendAction(armed);
    } else if (!hasRon && a.passCalls) {
      lastKey = key;
      sendAction({ type: 'pass', seat: v.you });
    }
    return;
  }

  if (v.sub === 'action' && v.turn === v.you) {
    if (a.win) {
      const tsumo = v.legal.find((x) => x.type === 'tsumo');
      if (tsumo) {
        lastKey = key;
        sendAction(tsumo);
        return;
      }
    }
    const q = get(queuedDiscard);
    // a premove was decided before this draw: if the draw makes a set with it
    // (pair / triplet / run), the decision is stale — cancel it and let the
    // player choose (no auto-discard of any kind this turn)
    if (q != null) {
      const me = v.seats.find((s) => s.seat === v.you);
      const hand = me?.hand ?? [];
      const pm = hand.find((t) => t.id === q);
      const dr = hand.find((t) => t.id === me?.drawnId);
      if (pm && dr && pm.id !== dr.id) {
        const rest = hand.filter((t) => t.id !== pm.id && t.id !== dr.id).map((t) => t.kind);
        const impact = drawImpact(pm.kind, dr.kind, rest);
        if (impact) {
          lastKey = key;
          queuedDiscard.set(null);
          premoveCanceled.set({ premove: pm.kind, drawn: dr.kind, impact });
          return;
        }
      }
    }
    if (q != null && !groupOfTile(q) && v.legal.some((x) => x.type === 'discard' && (x as any).tileId === q)) {
      lastKey = key;
      queuedDiscard.set(null);
      sendAction({ type: 'discard', seat: v.you, tileId: q });
      return;
    }
    if (a.tsumogiri) {
      const self = v.seats.find((s) => s.seat === v.you);
      // a drawn tile that slid into a group is being kept: never auto-discard it
      if (self?.drawnId != null && !groupOfTile(self.drawnId)) {
        lastKey = key;
        sendAction({ type: 'discard', seat: v.you, tileId: self.drawnId });
      }
    }
  }
}
