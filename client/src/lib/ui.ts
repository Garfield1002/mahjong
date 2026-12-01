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
