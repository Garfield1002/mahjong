/**
 * Pre-programmed / auto actions (the "keep it fast" layer).
 *
 * Players set toggles and can queue a discard during others' turns; when their
 * turn or claim arrives, the queued/auto action fires instantly. This reacts to
 * each incoming view and sends the appropriate action.
 */

import { writable, get } from 'svelte/store';
import { view, sendAction, sendNext } from './net';
import type { PlayerView } from '@mahjong/shared';

export interface AutoSettings {
  win: boolean; // auto-declare tsumo/ron when available
  passCalls: boolean; // auto-pass pon/chi/kan claim windows
  tsumogiri: boolean; // auto-discard the drawn tile on your turn
}

export const auto = writable<AutoSettings>({ win: false, passCalls: false, tsumogiri: false });
/** tile id the player has pre-selected to discard on their next turn */
export const queuedDiscard = writable<number | null>(null);

let lastKey = '';
let nextScheduled = false;

export function installAutoPlay(): void {
  view.subscribe((v) => {
    if (v) react(v);
  });
}

function react(v: PlayerView): void {
  if (v.phase !== 'playing') {
    queuedDiscard.set(null);
    // after a hand result, auto-advance so the game never stalls on the overlay
    if (v.phase === 'hand_end' && !nextScheduled) {
      nextScheduled = true;
      setTimeout(() => {
        nextScheduled = false;
        sendNext();
      }, 5000);
    }
    return;
  }
  nextScheduled = false;
  const a = get(auto);
  const key = `${v.turn}|${v.sub}|${v.wallRemaining}|${v.claim ? v.claim.kinds.join(',') : ''}`;
  if (key === lastKey) return;

  if (v.sub === 'claim' && v.claim) {
    const hasRon = v.claim.kinds.includes('ron');
    if (hasRon && a.win) {
      lastKey = key;
      sendAction({ type: 'ron', seat: v.you });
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
    if (q != null && v.legal.some((x) => x.type === 'discard' && (x as any).tileId === q)) {
      lastKey = key;
      queuedDiscard.set(null);
      sendAction({ type: 'discard', seat: v.you, tileId: q });
      return;
    }
    if (a.tsumogiri) {
      const self = v.seats.find((s) => s.seat === v.you);
      if (self?.drawnId != null) {
        lastKey = key;
        sendAction({ type: 'discard', seat: v.you, tileId: self.drawnId });
      }
    }
  }
}
