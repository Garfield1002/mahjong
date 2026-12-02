import { writable } from 'svelte/store';

/** Tile face data for rendering. */

export interface Face {
  main: string;
  sub: string;
  color: string;
}

const SUIT_KANJI: Record<string, string> = { m: '萬', p: '筒', s: '索' };
const SUIT_COLOR: Record<string, string> = { m: '#b23b2e', p: '#2a6fb0', s: '#1f8a4c' };
const HONORS = ['東', '南', '西', '北', '白', '發', '中'];
const HONOR_COLOR = ['#2b3a42', '#2b3a42', '#2b3a42', '#2b3a42', '#3a4a52', '#1f8a4c', '#b23b2e'];

export function face(kind: number): Face {
  if (kind >= 27) {
    const i = kind - 27;
    return { main: HONORS[i]!, sub: '', color: HONOR_COLOR[i]! };
  }
  const suit = kind < 9 ? 'm' : kind < 18 ? 'p' : 's';
  const rank = (kind % 9) + 1;
  return { main: String(rank), sub: SUIT_KANJI[suit]!, color: SUIT_COLOR[suit]! };
}

export const WIND_LABEL = ['East', 'South', 'West', 'North'];
export const WIND_KANJI = ['東', '南', '西', '北'];

export function windKanji(kind: number): string {
  return WIND_KANJI[kind - 27] ?? '?';
}
export function windName(kind: number): string {
  return WIND_LABEL[kind - 27] ?? '?';
}

/** The actual dora tile a dora-indicator points to (next in sequence, wrapping). */
export function doraFromIndicator(kind: number): number {
  if (kind < 27) {
    const base = Math.floor(kind / 9) * 9; // 0 man, 9 pin, 18 sou
    return base + (((kind - base) + 1) % 9);
  }
  if (kind <= 30) return 27 + (((kind - 27) + 1) % 4); // winds E→S→W→N→E
  return 31 + (((kind - 31) + 1) % 3); // dragons haku→hatsu→chun→haku
}

/** Short English gloss shown as a subtitle under each (romaji) yaku name. */
export const YAKU_EN: Record<string, string> = {
  Riichi: 'Declared ready',
  'Double riichi': 'Double ready declare',
  Ippatsu: 'One-shot',
  'Menzen tsumo': 'Concealed self-draw',
  Pinfu: 'All sequences, no fu',
  Tanyao: 'All simples',
  'Yakuhai (haku)': 'White dragon triplet',
  'Yakuhai (hatsu)': 'Green dragon triplet',
  'Yakuhai (chun)': 'Red dragon triplet',
  'Yakuhai (round wind)': 'Round wind triplet',
  'Yakuhai (seat wind)': 'Seat wind triplet',
  Iipeikou: 'One identical sequence pair',
  Ryanpeikou: 'Two identical sequence pairs',
  'Sanshoku doujun': 'Three-colour straight',
  'Sanshoku doukou': 'Three-colour triplets',
  Ittsuu: 'Pure straight (1-9)',
  Chanta: 'Terminal/honor in each set',
  Junchan: 'Terminal in each set',
  Toitoi: 'All triplets',
  Sanankou: 'Three concealed triplets',
  Sankantsu: 'Three kans',
  Chiitoitsu: 'Seven pairs',
  Honroutou: 'All terminals & honors',
  Shousangen: 'Little three dragons',
  Honitsu: 'Half flush',
  Chinitsu: 'Full flush',
  Haitei: 'Win on last draw',
  Houtei: 'Win on last discard',
  'Rinshan kaihou': 'Win on kan replacement',
  Chankan: 'Robbing a kan',
  Dora: 'Bonus tiles',
  'Aka dora': 'Red fives',
  'Ura dora': 'Hidden bonus (riichi)',
  Tenhou: 'Blessing of heaven',
  Chiihou: 'Blessing of earth',
  Daisangen: 'Big three dragons',
  Daisuushii: 'Big four winds',
  Shousuushii: 'Little four winds',
  Tsuuiisou: 'All honors',
  Chinroutou: 'All terminals',
  Ryuuiisou: 'All green',
  Suuankou: 'Four concealed triplets',
  'Suuankou tanki': 'Four concealed triplets (pair wait)',
  Suukantsu: 'Four kans',
  'Kokushi musou': 'Thirteen orphans',
  'Kokushi musou juusan menmachi': 'Thirteen orphans, 13-way wait',
  'Chuuren poutou': 'Nine gates',
  'Junsei chuuren poutou': 'Pure nine gates',
};
export function yakuEnglish(name: string): string {
  return YAKU_EN[name] ?? '';
}

/** kinds that are dora right now (set by the table; Tile gives them a holo sheen) */
export const doraKinds = writable<Set<number>>(new Set());
