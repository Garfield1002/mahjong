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

/**
 * How big the moment is: 0 a riichi or a plain win, 1 mangan / haneman, 2
 * baiman / sanbaiman, 3 a yakuman (its own scene).
 */
export type CutinTier = 0 | 1 | 2 | 3;

export interface Cutin {
  id: number;
  name: string;
  you: boolean;
  kind: CutinKind;
  from?: string;
  tier: CutinTier;
  /** "Mangan", "Haneman"… (tier 1–2) */
  limit?: string;
  /** the hand's name: the limit, then its main yaku ("Mangan · Riichi · Tanyao") */
  hand?: string;
  /** a yakuman: its names, and the hand laid out tile by tile */
  yakuman?: { names: string[]; kanji: string[]; tiles: { kind: number; red: boolean; win?: boolean }[] };
  /** two or three winners, a line each */
  names?: string[];
  /** a phone lying on the table: degrees to turn it, to face the player */
  turn?: number;
}

/** how long each tier holds the table (the result card waits for it) */
export const CUTIN_MS: Record<CutinTier, number> = { 0: 1700, 1: 2300, 2: 2600, 3: 4800 };

export function tierOf(limit: string, yakuman: number): CutinTier {
  if (yakuman > 0 || /yakuman/i.test(limit)) return 3;
  if (limit === 'Baiman' || limit === 'Sanbaiman') return 2;
  if (limit === 'Mangan' || limit === 'Haneman') return 1;
  return 0;
}

/** yakuman names in kanji, for the yakuman scene */
export const YAKUMAN_KANJI: Record<string, string> = {
  'Kokushi musou': '国士無双',
  'Kokushi musou juusan menmachi': '国士無双十三面',
  Daisangen: '大三元',
  Suuankou: '四暗刻',
  'Suuankou tanki': '四暗刻単騎',
  Tsuuiisou: '字一色',
  Ryuuiisou: '緑一色',
  Chinroutou: '清老頭',
  Shousuushii: '小四喜',
  Daisuushii: '大四喜',
  'Chuuren poutou': '九蓮宝燈',
  'Junsei chuuren poutou': '純正九蓮宝燈',
  Suukantsu: '四槓子',
  Tenhou: '天和',
  Chiihou: '地和',
  'Kazoe yakuman': '数え役満',
};

/** the hand's name for the cut-in: its limit, then its biggest yaku (dora aren't yaku) */
export function handName(limit: string, yaku: { name: string; han: number }[], max = 3): string {
  const ys = yaku.filter((y) => !/dora$/i.test(y.name)).sort((a, b) => b.han - a.han);
  const names = ys.slice(0, max).map((y) => y.name);
  if (ys.length > max) names[max - 1] += `\u00a0+${ys.length - max}`;
  return [...(limit && !/yakuman/i.test(limit) ? [limit] : []), ...names].join(' · ');
}

export const cutin = writable<Cutin | null>(null);
let cutinId = 0;
export function showCutin(
  name: string,
  you: boolean,
  kind: CutinKind = 'riichi',
  from?: string,
  big: { tier?: CutinTier; limit?: string; hand?: string; yakuman?: Cutin['yakuman']; turn?: number; names?: string[] } = {},
): void {
  const id = ++cutinId;
  const tier = big.tier ?? 0;
  cutin.set({ id, name, you, kind, tier, ...(from ? { from } : {}), ...(big.limit ? { limit: big.limit } : {}), ...(big.hand ? { hand: big.hand } : {}), ...(big.yakuman ? { yakuman: big.yakuman } : {}), ...(big.turn === undefined ? {} : { turn: big.turn }), ...(big.names && big.names.length > 1 ? { names: big.names } : {}) });
  if (tier === 3) {
    // a long, rising buzz as the gold lands, then the hand
    haptic([40, 60, 40, 60, 80, 120, 200]);
    setTimeout(() => shake(), 1250);
  } else {
    haptic(tier ? [30, 40, 60, 80, 120] : [30, 40, 60]);
    setTimeout(() => shake(), 380);
    if (tier) setTimeout(() => shake(), 880); // the seal lands
  }
  if (kind === 'riichi') play('riichi'); // a win has its own sound (Table)
  setTimeout(() => cutin.update((c) => (c?.id === id ? null : c)), CUTIN_MS[tier]);
}
