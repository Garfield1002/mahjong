/**
 * Your waits while you're tenpai: which tiles complete the hand, how many of
 * each are still unseen (not in your hand, any pond, any meld, or the dora
 * indicators), and whether you're furiten on them (a wait in your own pond, or a winning tile
 * you let go by).
 * Computed from your own view only, like a player counting at the table.
 */

import { countsOf, isAgari, shanten } from '@mahjong/engine';
import type { PlayerView } from '@mahjong/shared';

export interface Waits {
  waits: { kind: number; left: number }[];
  furiten: boolean;
}

export function waitsOf(v: PlayerView): Waits | null {
  if (v.phase !== 'playing') return null;
  const me = v.seats.find((s) => s.seat === v.you);
  const hand = me?.hand;
  if (!me || !hand) return null;
  // only with a 13-tile shape (not while holding a drawn tile to discard)
  if (hand.length % 3 !== 1) return null;
  const melds = me.melds.length;
  const counts = countsOf(hand.map((t) => t.kind));
  if (shanten(counts, melds) !== 0) return null;

  const seen = new Array(34).fill(0);
  for (const t of hand) seen[t.kind]++;
  for (const s of v.seats) {
    for (const d of s.discards) if (d.calledBy == null) seen[d.kind]++;
    for (const m of s.melds) for (const k of m.tiles) seen[k]++;
  }
  for (const ind of v.doraIndicators) seen[ind]++;

  const waits: Waits['waits'] = [];
  for (let k = 0; k < 34; k++) {
    if (counts[k]! >= 4) continue;
    counts[k]!++;
    if (isAgari(counts, melds)) waits.push({ kind: k, left: Math.max(0, 4 - seen[k]) });
    counts[k]!--;
  }
  if (!waits.length) return null;
  const mine = new Set(me.discards.map((d) => d.kind));
  return { waits, furiten: !!v.furitenLock || waits.some((w) => mine.has(w.kind)) };
}
