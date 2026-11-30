/**
 * Tile model.
 *
 * A tile "kind" is an integer 0..33 identifying one of the 34 distinct tiles:
 *   0-8   man (1m..9m)   "characters"
 *   9-17  pin (1p..9p)   "circles"
 *   18-26 sou (1s..9s)   "bamboo"
 *   27-33 honors: 27=East 28=South 29=West 30=North 31=Haku(white) 32=Hatsu(green) 33=Chun(red)
 *
 * Red fives (aka dora) are a physical property of a specific 5-tile, not a new kind.
 * The engine tracks them where they matter (dora han, wall), but shanten/agari work on kinds.
 */

export const NUM_KINDS = 34;

export type Suit = 'm' | 'p' | 's' | 'z';

export const SUIT_BASE: Record<Exclude<Suit, 'z'>, number> & { z: number } = {
  m: 0,
  p: 9,
  s: 18,
  z: 27,
};

/** Kind index for a suited tile (suit m/p/s, rank 1..9) or honor (suit z, rank 1..7). */
export function kindOf(suit: Suit, rank: number): number {
  return SUIT_BASE[suit] + (rank - 1);
}

export function suitOf(kind: number): Suit {
  if (kind < 9) return 'm';
  if (kind < 18) return 'p';
  if (kind < 27) return 's';
  return 'z';
}

/** 1..9 for suited tiles, 1..7 for honors (wind/dragon ordinal). */
export function rankOf(kind: number): number {
  if (kind < 27) return (kind % 9) + 1;
  return kind - 27 + 1;
}

export function isHonor(kind: number): boolean {
  return kind >= 27;
}

export function isWind(kind: number): boolean {
  return kind >= 27 && kind <= 30;
}

export function isDragon(kind: number): boolean {
  return kind >= 31 && kind <= 33;
}

export function isSuited(kind: number): boolean {
  return kind < 27;
}

/** Terminal = suited 1 or 9. */
export function isTerminal(kind: number): boolean {
  return isSuited(kind) && (rankOf(kind) === 1 || rankOf(kind) === 9);
}

/** Yaochuu = terminal or honor (the 13 "edge" tiles). */
export function isYaochuu(kind: number): boolean {
  return isHonor(kind) || isTerminal(kind);
}

/** Simple = suited 2..8. */
export function isSimple(kind: number): boolean {
  return isSuited(kind) && !isTerminal(kind);
}

/** The 13 yaochuu kinds (for kokushi etc.). */
export const YAOCHUU_KINDS: readonly number[] = [
  0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33,
];

const SUIT_LETTERS: Suit[] = ['m', 'p', 's', 'z'];

/** Human/notation string for a single kind, e.g. 0 -> "1m", 27 -> "1z" (East). */
export function kindToString(kind: number): string {
  return `${rankOf(kind)}${suitOf(kind)}`;
}

/** Mahjong-soul / mjai single-tile string, e.g. "5m", "0p" (red 5p), "E"/"1z". */
export function kindToDisplay(kind: number, red = false): string {
  if (red && isSuited(kind) && rankOf(kind) === 5) {
    return `0${suitOf(kind)}`;
  }
  return kindToString(kind);
}

/** Parse an mjai tile string ("5m", "0p" red five, "E","S","W","N","P","F","C" or "1z".."7z"). */
export function parseMjaiTile(s: string): { kind: number; red: boolean } {
  const named: Record<string, number> = {
    E: 27, S: 28, W: 29, N: 30, P: 31, F: 32, C: 33,
  };
  if (s in named) return { kind: named[s]!, red: false };
  // standard mjai writes red fives as 5mr/5pr/5sr; some converters use 0m
  const m = /^([0-9])([mpsz])(r?)$/.exec(s);
  if (!m) throw new Error(`bad tile string: ${s}`);
  const rank = Number(m[1]);
  const suit = m[2] as Suit;
  if (m[3] === 'r') {
    if (rank !== 5 || suit === 'z') throw new Error(`bad red tile: ${s}`);
    return { kind: kindOf(suit, 5), red: true };
  }
  if (rank === 0) {
    // red five
    if (suit === 'z') throw new Error(`red honor is invalid: ${s}`);
    return { kind: kindOf(suit, 5), red: true };
  }
  return { kind: kindOf(suit, rank), red: false };
}

export interface ParsedHand {
  /** length-34 count array */
  counts: number[];
  /** flat list of kinds (one entry per tile) */
  tiles: number[];
  /** number of red fives present */
  aka: number;
}

/**
 * Parse a compact hand string like "123m 456p 789s 11z 55m" where trailing
 * letter applies to the preceding digits. "0" means a red five.
 * Spaces are ignored. Honors use z with rank 1..7.
 */
export function parseHand(str: string): ParsedHand {
  const counts = new Array<number>(NUM_KINDS).fill(0);
  const tiles: number[] = [];
  let aka = 0;
  const clean = str.replace(/\s+/g, '');
  let digits: number[] = [];
  for (const ch of clean) {
    if (ch >= '0' && ch <= '9') {
      digits.push(Number(ch));
    } else if (ch === 'm' || ch === 'p' || ch === 's' || ch === 'z') {
      for (const d of digits) {
        let rank = d;
        let red = false;
        if (d === 0) {
          if (ch === 'z') throw new Error('red honor invalid');
          rank = 5;
          red = true;
          aka++;
        }
        const kind = kindOf(ch, rank);
        counts[kind]!++;
        tiles.push(kind);
      }
      digits = [];
    } else {
      throw new Error(`bad char in hand string: ${ch}`);
    }
  }
  if (digits.length) throw new Error(`dangling digits in hand string: ${str}`);
  return { counts, tiles, aka };
}

export function emptyCounts(): number[] {
  return new Array<number>(NUM_KINDS).fill(0);
}

export function countsOf(tiles: number[]): number[] {
  const c = emptyCounts();
  for (const t of tiles) c[t]!++;
  return c;
}

export function totalCount(counts: number[]): number {
  let n = 0;
  for (const v of counts) n += v;
  return n;
}

/** Dora kind pointed to by an indicator kind (indicators point to the "next" tile). */
export function doraFromIndicator(indicator: number): number {
  if (isSuited(indicator)) {
    const base = SUIT_BASE[suitOf(indicator) as Exclude<Suit, 'z'>];
    const rank = rankOf(indicator);
    const nextRank = rank === 9 ? 1 : rank + 1;
    return base + (nextRank - 1);
  }
  if (isWind(indicator)) {
    // E->S->W->N->E  (kinds 27..30 cycle)
    return indicator === 30 ? 27 : indicator + 1;
  }
  // dragons Haku->Hatsu->Chun->Haku (31..33 cycle)
  return indicator === 33 ? 31 : indicator + 1;
}
