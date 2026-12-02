/** Responsive UI scale: enlarge tiles/controls on wider screens (tablet). */

import { writable } from 'svelte/store';

export const uiScale = writable(1);

function compute(): number {
  const w = window.innerWidth;
  // a big desktop screen: everything a size up again
  if (w >= 1800 && window.innerHeight >= 1150) return 2;
  if (w >= 1000) return 1.5;
  if (w >= 760) return 1.3;
  return 1;
}

export function installScale(): void {
  const set = () => uiScale.set(compute());
  set();
  window.addEventListener('resize', set, { passive: true });
}

/**
 * Tile labels (per device, off by default): a small 1–9 or E/S/W/N in each
 * tile's corner, for players still learning the characters (and their
 * audience, on a stream).
 */
const LABELS_KEY = 'mahjong.labels';
export const tileLabels = writable(typeof localStorage !== 'undefined' && localStorage.getItem(LABELS_KEY) === '1');
tileLabels.subscribe((on) => {
  if (typeof localStorage !== 'undefined') localStorage.setItem(LABELS_KEY, on ? '1' : '0');
});
export const toggleLabels = (): void => tileLabels.update((v) => !v);
/** the course always labels its tiles (beginners are reading them), whatever the setting */
export const courseLabels = writable(false);

/** the corner label for a tile kind: '1'–'9', a wind letter, none for dragons (Tile gives them a coloured dot) */
export function labelOf(kind: number): string {
  if (kind < 27) return String((kind % 9) + 1);
  return kind < 31 ? 'ESWN'[kind - 27]! : '';
}

/** the keyboard card (? or the keys chip) */
export const keyHelp = writable(false);
