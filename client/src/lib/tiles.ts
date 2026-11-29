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
