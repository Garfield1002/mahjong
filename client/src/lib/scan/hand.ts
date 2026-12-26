/**
 * From tiles as they lie on the table to a hand: reading order, then which
 * tiles are called (a sideways tile marks a call, two face down a closed kan),
 * then the score. Nothing here knows about photos or the screen.
 */
import { isAgari, rankOf, scoreHand, type CalledMeld, type ScoreResult } from '@mahjong/engine';
import { middle, sides, type Point, type Quad } from './image';
import type { Seen } from './see';

/** one tile of the row, as the player sees and edits it */
export interface RowTile {
  id: number;
  kind: number;
  red: boolean;
  /** lying sideways */
  side: boolean;
  /** face down */
  back: boolean;
  /** 0-1: how sure the reader was; 1 once a person set it */
  sure: number;
  /** a gap before it */
  gap: boolean;
}

let ids = 0;
export const newTile = (kind: number, red = false, more: Partial<RowTile> = {}): RowTile => ({ id: ++ids, kind, red, side: false, back: false, sure: 1, gap: false, ...more });

interface Placed {
  s: Seen;
  x: number;
  y: number;
  w: number;
  h: number;
  side: boolean;
}

/** Rows of tiles in reading order. A photo taken from the side or from across the table is turned first. */
export function rows(seen: Seen[]): RowTile[][] {
  if (!seen.length) return [];
  const vote = [0, 0, 0, 0];
  for (const s of seen) {
    if (s.back) continue;
    vote[s.turn]! += s.either ? 0.5 * s.sure : s.sure;
    if (s.either) vote[(s.turn + 2) % 4]! += 0.49 * s.sure;
  }
  let most = vote.indexOf(Math.max(...vote));
  // players leave single tiles upside down; only a row that is nearly all so was shot from across the table
  if (most === 2 && vote[2]! < 3 * vote[0]!) most = 0;
  const spin = ([x, y]: Point): Point => (most === 0 ? [x, y] : most === 1 ? [y, -x] : most === 2 ? [-x, -y] : [-y, x]);
  const all = seen.map((s) => {
    // corners follow the turn too, so they start from the new top left
    const q = s.quad.map(spin) as Quad;
    const r = q.map((_, i) => q[(i + most) % 4]!) as Quad;
    return { s, q: r, side: (s.turn - most + 4) % 2 === 1 };
  });
  // level the row: the lean of the tiles' own top and bottom edges
  let ex = 0, ey = 0;
  for (const { q } of all) {
    ex += q[1][0] - q[0][0] + q[2][0] - q[3][0];
    ey += q[1][1] - q[0][1] + q[2][1] - q[3][1];
  }
  const n = Math.hypot(ex, ey) || 1;
  const c = ex / n, d = ey / n;
  const placed: Placed[] = all.map(({ s, q, side }) => {
    const [x, y] = middle(q);
    const [w, h] = sides(q);
    return { s, side, x: x * c + y * d, y: y * c - x * d, w, h };
  });
  placed.sort((a, b) => a.x - b.x);
  const lines: Placed[][] = [];
  for (const p of placed) {
    let best: Placed[] | undefined;
    let off = Infinity;
    for (const l of lines) {
      const q = l[l.length - 1]!;
      const dy = Math.abs(p.y - q.y);
      // it stands to the right of the row's last tile, not over it
      if (p.x - q.x > 0.4 * Math.min(p.w, q.w) && dy < 0.5 * Math.max(p.h, q.h) && dy < off) (best = l), (off = dy);
    }
    if (best) best.push(p);
    else lines.push([p]);
  }
  // a sideways tile on top of a sideways tile: an added kan
  for (const l of [...lines]) {
    if (l.length !== 1 || !l[0]!.side) continue;
    const t = l[0]!;
    for (const m of lines) {
      const i = m === l ? -1 : m.findIndex((u) => u.side && Math.abs(u.x - t.x) < 0.5 * u.w && Math.abs(u.y - t.y) < 1.5 * u.h);
      if (i < 0) continue;
      m.splice(i + 1, 0, { ...t, x: m[i]!.x + 0.01 });
      lines.splice(lines.indexOf(l), 1);
      break;
    }
  }
  const mid = (l: Placed[]) => l.reduce((a, p) => a + p.y, 0) / l.length;
  lines.sort((a, b) => mid(a) - mid(b));
  return lines.map((l) =>
    l.map((p, i) => {
      const q = l[i - 1];
      const gap = !!q && p.x - q.x - (p.w + q.w) / 2 > 0.3 * Math.min(p.w, q.w, p.h, q.h);
      return newTile(p.s.kind, p.s.red, { side: p.side, back: p.s.back, sure: p.s.sure, gap });
    }),
  );
}

/** The hand zone as one row: the longest line first, a gap between lines. */
export function handRow(seen: Seen[]): RowTile[] {
  const r = rows(seen);
  const long = r.reduce((a, l, i) => (l.length > (r[a]?.length ?? 0) ? i : a), 0);
  const order = r.length ? [r[long]!, ...r.filter((_, i) => i !== long)] : [];
  const row = order.flatMap((l, k) => l.map((t, i) => (k && !i ? { ...t, gap: true } : t)));
  // more than a hand holds: a doubtful tile standing alone is a stick, a card, a corner of the table
  const four = new Set(row.filter((t) => !t.back && row.filter((u) => !u.back && u.kind === t.kind).length === 4).map((t) => t.kind)).size;
  const most = 14 + four + row.filter((t) => t.back).length / 2;
  const alone = (i: number) => (i === 0 || row[i]!.gap) && (i + 1 === row.length || row[i + 1]!.gap);
  while (row.length > most) {
    const i = row.reduce((a, t, j) => (t.sure < 0.65 && alone(j) && (a < 0 || t.sure < row[a]!.sure) ? j : a), -1);
    if (i < 0) break;
    row.splice(i, 1);
  }
  // a closed kan shows two backs, or one next to three alike when there are tiles to spare;
  // any other lone one is a plain haku in the shade
  const pairs = Math.floor(row.filter((t) => t.back).length / 2);
  const three = (l: RowTile[]) => l.length === 3 && l.every((t) => !t.back && t.kind === l[0]!.kind);
  const kan = (i: number) => row.length > 14 + four + pairs && (three(row.slice(Math.max(0, i - 3), i)) || three(row.slice(i + 1, i + 4)));
  return row.map((t, i) => (t.back && !kan(i) && !row.some((u, j) => j !== i && u.back && Math.abs(i - j) <= 3) ? { ...t, back: false, kind: 31, sure: Math.min(t.sure, 0.5) } : t));
}

/** The dora zone: indicators in the first line, the ura under them in the next. The dead wall's backs don't count. */
export function doraRows(seen: Seen[]): { dora: RowTile[]; ura: RowTile[] } {
  const r = rows(seen).map((l) => l.filter((t) => !t.back).map((t) => ({ ...t, side: false, gap: false }))).filter((l) => l.length);
  return { dora: (r[0] ?? []).slice(0, 5), ura: (r[1] ?? []).slice(0, 5) };
}

// ---- which tiles are called ----

export interface Group {
  type: 'chi' | 'pon' | 'minkan' | 'ankan';
  /** where it starts in the row, and how many tiles */
  at: number;
  n: number;
  low: number;
}

function groupAt(t: RowTile[], at: number, n: 3 | 4): Group | null {
  const g = t.slice(at, at + n);
  if (g.length < n) return null;
  const face = g.filter((x) => !x.back).map((x) => x.kind).sort((a, b) => a - b);
  const side = g.filter((x) => x.side && !x.back).length;
  const backs = n - face.length;
  const low = face[0]!;
  const same = face.length > 0 && face.every((k) => k === low);
  if (n === 4) {
    if (!same) return null;
    // two face down, or one, or (just shown, or the players don't mind) none
    if (backs <= 2 && !side) return { type: 'ankan', at, n, low };
    return !backs && (side === 1 || side === 2) ? { type: 'minkan', at, n, low } : null;
  }
  if (backs || side !== 1) return null;
  if (same) return { type: 'pon', at, n, low };
  const run = low < 27 && rankOf(low) <= 7 && face[1] === low + 1 && face[2] === low + 2;
  return run ? { type: 'chi', at, n, low } : null;
}

export interface Hand {
  groups: Group[];
  /** indices into the row of the tiles in hand, the winning tile included */
  closed: number[];
  /** index of the winning tile */
  win: number | null;
  /** four sets and a pair, or one of the special shapes */
  complete: boolean;
}

/**
 * The reading that explains the most sideways and face-down tiles, then one
 * that makes a finished hand, then the likeliest on a table. A sideways tile
 * is a call or the winning tile: calls lie apart from the hand, and a chi's
 * sideways tile comes first (it's always taken from the left); the winning
 * tile ends the hand. Four alike lying plainly are a closed kan only when the
 * hand would otherwise hold too many tiles.
 */
export function readHand(t: RowTile[], winId: number | null = null): Hand {
  let best: Hand | null = null;
  let top = -Infinity;
  const odd = (x: RowTile) => x.side || x.back;
  const judge = (groups: Group[]) => {
    const inGroup = new Set(groups.flatMap((g) => Array.from({ length: g.n }, (_, i) => g.at + i)));
    const closed = t.map((_, i) => i).filter((i) => !inGroup.has(i));
    const loose = closed.filter((i) => odd(t[i]!));
    const chosen = closed.find((i) => t[i]!.id === winId);
    // set apart: sideways, or alone after a gap; otherwise the last one drawn
    const apart = closed.filter((i) => t[i]!.gap && (i + 1 === t.length || t[i + 1]!.gap || inGroup.has(i + 1)));
    const win = chosen ?? loose.find((i) => t[i]!.side && !t[i]!.back) ?? apart[apart.length - 1] ?? closed[closed.length - 1] ?? null;
    const counts = new Array<number>(34).fill(0);
    for (const i of closed) if (!t[i]!.back) counts[t[i]!.kind]!++;
    const complete = closed.length === 14 - 3 * groups.length && !loose.some((i) => t[i]!.back) && isAgari(counts, groups.length);
    let odds = 0;
    for (const g of groups) {
      if (t.slice(g.at + 1, g.at + g.n).some((x) => x.gap)) odds -= 1;
      if (g.at > 0 && !t[g.at]!.gap && !inGroup.has(g.at - 1)) odds -= 4;
      if (g.type === 'chi' && !t[g.at]!.side) odds -= 3.5;
      if (g.type === 'ankan' && !t.slice(g.at, g.at + 4).some((x) => x.back)) odds -= 6;
    }
    odds -= 10 * Math.max(0, closed.length - (14 - 3 * groups.length));
    // a tile a person called the winner isn't in a call
    if (winId !== null && chosen === undefined && t.some((x) => x.id === winId)) odds -= 50;
    let bad = loose.length;
    if (win !== null && t[win]!.side && !t[win]!.back) {
      bad--;
      odds -= win + 1 === t.length || t[win + 1]!.gap || inGroup.has(win + 1) ? 3 : 8;
    }
    const v = -100 * bad + (complete ? 20 : 0) + odds;
    if (v > top) (top = v), (best = { groups: [...groups], closed, win, complete });
  };
  const walk = (from: number, groups: Group[]) => {
    judge(groups);
    if (groups.length === 4) return;
    for (let i = from; i < t.length; i++)
      for (const n of [4, 3] as const) {
        const g = groupAt(t, i, n);
        if (g) walk(i + n, [...groups, g]);
      }
  };
  walk(0, []);
  return best!;
}

// ---- the score ----

export interface Situation {
  tsumo: boolean;
  /** 27 East .. 30 North */
  seat: number;
  round: number;
  riichi: 0 | 1 | 2;
  ippatsu: boolean;
  /** won on the very last tile */
  last: boolean;
  /** tsumo: on the tile drawn for a kan. ron: on the tile added to a kan */
  kan: boolean;
  /** won on the first draw */
  first: boolean;
  honba: number;
  sticks: number;
}

export interface Scored {
  hand: Hand;
  score: ScoreResult | null;
  /** why there's no score */
  why: string;
}

const LETTER = ['East', 'South', 'West', 'North', 'white dragon', 'green dragon', 'red dragon'];
const nameOf = (k: number) => (k >= 27 ? LETTER[k - 27]! : `${rankOf(k)}${'mps'[Math.floor(k / 9)]}`);

/** How many tiles a row should have: a hand of 14, one more for each kan. */
export function shortBy(t: RowTile[], hand: Hand): number {
  return 14 + hand.groups.filter((g) => g.n === 4).length - t.length;
}

export function scoreRow(t: RowTile[], winId: number | null, dora: RowTile[], ura: RowTile[], s: Situation): Scored {
  const hand = readHand(t, winId);
  const no = (why: string): Scored => ({ hand, score: null, why });
  if (!t.length) return no('');
  const total = new Array<number>(34).fill(0);
  for (const x of t) if (!x.back) total[x.kind]!++;
  for (const g of hand.groups) if (g.type === 'ankan') total[g.low]! += t.slice(g.at, g.at + 4).filter((x) => x.back).length;
  for (const x of [...dora, ...(s.riichi ? ura : [])]) total[x.kind]!++;
  const many = total.findIndex((n) => n > 4);
  if (many >= 0) return no(`${total[many]} × ${nameOf(many)}: there are only four`);
  const off = shortBy(t, hand);
  if (off) return no(off > 0 ? `${off} tile${off > 1 ? 's' : ''} short` : `${-off} tile${off < -1 ? 's' : ''} too many`);
  if (hand.closed.some((i) => t[i]!.back)) return no('A tile is face down');
  const loose = hand.closed.filter((i) => t[i]!.side && i !== hand.win);
  if (loose.length) return no('A sideways tile is in no call');
  if (!hand.complete || hand.win === null) return no('Not a winning hand');

  const concealed = new Array<number>(34).fill(0);
  for (const i of hand.closed) concealed[t[i]!.kind]!++;
  const melds: CalledMeld[] = hand.groups.map((g) => ({
    type: g.type,
    low: g.low,
    tiles: g.type === 'chi' ? [g.low, g.low + 1, g.low + 2] : new Array<number>(g.n).fill(g.low),
    aka: t.slice(g.at, g.at + g.n).filter((x) => x.red).length,
  }));
  const menzen = melds.every((m) => m.type === 'ankan');
  const riichi = menzen ? s.riichi : 0;
  const kans = melds.some((m) => m.tiles.length === 4);
  const first = s.first && s.tsumo && !melds.length && !riichi;
  const rinshan = s.kan && s.tsumo && kans;
  const score = scoreHand({
    concealed,
    melds,
    winTile: t[hand.win]!.kind,
    winTileRed: t[hand.win]!.red,
    winType: s.tsumo ? 'tsumo' : 'ron',
    roundWind: s.round,
    seatWind: s.seat,
    doraIndicators: dora.map((x) => x.kind),
    uraIndicators: riichi ? ura.map((x) => x.kind) : [],
    aka: t.filter((x) => x.red).length,
    riichi: riichi === 1,
    doubleRiichi: riichi === 2,
    ippatsu: !!riichi && s.ippatsu && !rinshan, // any kan ends it
    haitei: s.last && s.tsumo && !rinshan,
    houtei: s.last && !s.tsumo && !s.kan,
    rinshan,
    chankan: s.kan && !s.tsumo,
    tenhou: first && s.seat === 27,
    chiihou: first && s.seat !== 27,
    honba: s.honba,
    riichiSticks: s.sticks,
  });
  return score.agari ? { hand, score, why: '' } : no('No yaku');
}
