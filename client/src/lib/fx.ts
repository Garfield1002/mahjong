/** Game-feel helpers: screen shake, haptics, count-up numbers, the riichi cut-in. */

import { writable } from 'svelte/store';
import { play } from './sound';

export const reducedMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** jolt the whole app once (no-op under reduced motion) */
export function shake(): void {
  const el = document.getElementById('app');
  if (!el || reducedMotion()) return;
  el.classList.remove('shake');
  void el.offsetWidth; // restart the animation
  el.classList.add('shake');
  setTimeout(() => el.classList.remove('shake'), 450);
}

/** a short buzz where the device supports it (Android); silently ignored elsewhere */
export function haptic(pattern: number | number[]): void {
  // browsers refuse (and log a warning) until the page has had a tap
  if ((navigator as any).userActivation && !(navigator as any).userActivation.hasBeenActive) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* not allowed before a user gesture: fine */
  }
}

/**
 * Svelte action: count the element's text up from 0 to `to` (ease-out), after
 * `delay` ms. Formats with the locale's grouping.
 */
export function countUp(node: HTMLElement, opts: { to: number; delay?: number; ms?: number }) {
  let raf = 0;
  let timer: ReturnType<typeof setTimeout>;
  const run = ({ to, delay = 0, ms = 900 }: typeof opts) => {
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    if (reducedMotion()) {
      node.textContent = to.toLocaleString();
      return;
    }
    node.textContent = '0';
    timer = setTimeout(() => {
      const t0 = performance.now();
      const step = (t: number) => {
        const p = Math.min(1, (t - t0) / ms);
        const e = 1 - Math.pow(1 - p, 3);
        // land on round hundreds on the way up, like a ticking counter
        node.textContent = (p < 1 ? Math.round((to * e) / 100) * 100 : to).toLocaleString();
        if (p < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }, delay);
  };
  run(opts);
  return {
    update: run,
    destroy() {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    },
  };
}

/** the cut-in currently on screen: a riichi (net.ts / the course), or a win (Table, as a hand ends) */
export type CutinKind = 'riichi' | 'ron' | 'tsumo';
export const cutin = writable<{ id: number; name: string; you: boolean; kind: CutinKind; from?: string } | null>(null);
let cutinId = 0;
export function showCutin(name: string, you: boolean, kind: CutinKind = 'riichi', from?: string): void {
  const id = ++cutinId;
  cutin.set({ id, name, you, kind, ...(from ? { from } : {}) });
  haptic([30, 40, 60]);
  if (kind === 'riichi') play('riichi'); // a win has its own sound (Table)
  setTimeout(() => shake(), 380);
  setTimeout(() => cutin.update((c) => (c?.id === id ? null : c)), 1700);
}
