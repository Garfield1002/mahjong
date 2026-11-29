/** Manual hand arrangement: a custom tile-id order the player drags into place. */

import { writable } from 'svelte/store';
import type { TileView } from '@mahjong/engine';

/** tile ids in the player's preferred order; null = auto-sort by kind */
export const handOrder = writable<number[] | null>(null);

/** true while a hand tile is being dragged out over the mat (ready to discard),
 * so the table can light up the drop zone */
export const discardArmed = writable(false);

export function resetOrder(): void {
  handOrder.set(null);
}

/** Order the concealed tiles (excluding the drawn tile) by the custom order. */
export function orderConcealed(
  tiles: TileView[],
  order: number[] | null,
): TileView[] {
  const sorted = [...tiles].sort((a, b) => a.kind - b.kind || Number(a.red) - Number(b.red));
  if (!order) return sorted;
  const pos = new Map(order.map((id, i) => [id, i]));
  // known ids keep their chosen slot; unknown (freshly drawn+kept) fall to the end by kind
  return sorted.sort((a, b) => {
    const pa = pos.has(a.id) ? pos.get(a.id)! : 1e6 + a.kind;
    const pb = pos.has(b.id) ? pos.get(b.id)! : 1e6 + b.kind;
    return pa - pb;
  });
}
