import { describe, expect, it } from 'vitest';
import { doraRows, handRow, newTile, readHand, scoreRow, type RowTile, type Situation } from './hand';
import type { Seen } from './see';
import { guessZones } from './reader';
import type { Point, Quad } from './image';

/** "123m 5'55z" : ' marks the tile before it as sideways, _ is face down, a space is a gap, 0 a red five */
function row(s: string): RowTile[] {
  const out: RowTile[] = [];
  let wait: RowTile[] = [];
  let gap = false;
  for (const ch of s) {
    if (ch === ' ') gap = out.length > 0;
    else if (ch === "'") out[out.length - 1]!.side = true;
    else if (ch === '_') out.push(newTile(0, false, { back: true, gap })), (gap = false);
    else if (ch >= '0' && ch <= '9') {
      const t = newTile(ch === '0' ? 4 : Number(ch) - 1, ch === '0', { gap });
      gap = false;
      out.push(t);
      wait.push(t);
    } else {
      for (const t of wait) t.kind += 'mpsz'.indexOf(ch) * 9;
      wait = [];
    }
  }
  return out;
}
const S: Situation = { tsumo: false, seat: 28, round: 27, riichi: 0, ippatsu: false, last: false, kan: false, first: false, honba: 0, sticks: 0 };
const score = (h: string, s: Partial<Situation> = {}, dora = '', ura = '') => scoreRow(row(h), null, row(dora), row(ura), { ...S, ...s });
const types = (h: string) => readHand(row(h)).groups.map((g) => g.type);

describe('calls from sideways tiles', () => {
  it('reads chi, pon, open kan, added kan and closed kan', () => {
    expect(types("234m 55p 3'12s 777'z 6'666p")).toEqual(['chi', 'pon', 'minkan']);
    expect(types("23455m 1'11z 99'9'9s _44_p")).toEqual(['pon', 'minkan', 'ankan']);
    expect(types('123456789m1155p')).toEqual([]);
  });
  it('reads a closed kan however it lies', () => {
    for (const kan of ['_44_p', '4__4p', '444_p', '_444p', '4444p'])
      for (const gap of ['', ' ']) {
        expect(types(`234m567m678s33s${gap}${kan}`), kan).toEqual(['ankan']);
        expect(types(`${kan}${gap}234m567m678s33s`), kan).toEqual(['ankan']);
      }
    // two of them
    expect(types('234m678s33s 4444p 777_z')).toEqual(['ankan', 'ankan']);
    // the winning tile set apart after one
    expect(readHand(row('234m567m67s33s 4444p 8s')).win).toBe(14);
  });
  it('leaves four alike in the hand when they fit there', () => {
    expect(types('4444p56p 234m678s33s')).toEqual([]);
    expect(types("4444p56p 678s33s 7'77z")).toEqual(['pon']);
  });
  it('scores one: closed, with its fu', () => {
    const s = score('234m567m678s33s 4444p', { riichi: 1 });
    expect(s.why).toBe('');
    expect(s.score!.yaku.map((y) => y.name)).toContain('Riichi');
    expect(s.score!.fu).toBe(score('234m567m678s33s _44_p', { riichi: 1 }).score!.fu);
  });
  it('tells the winning tile from a call', () => {
    // photo 187: 8p was won on; the chi and the pon lie apart
    const h = readHand(row("22p406m678'p 3'12p 77'7z"));
    expect(h.groups.map((g) => g.type)).toEqual(['chi', 'pon']);
    expect(h.win).toBe(7);
    // a triplet finished by the winning tile, and the same three as a pon
    expect(readHand(row("111p888p444z99s777'm")).groups).toEqual([]);
    expect(readHand(row("111p888p444z99s777'm")).win).toBe(13);
    expect(types("111p888p444z99s 777'm")).toEqual(['pon']);
    // with the winning tile named, a second sideways tile is a call again
    const t = row("111p888p444z99s777'm");
    expect(readHand(t, t[10]!.id).groups.map((g) => g.type)).toEqual(['pon']);
  });
  it('settles a doubtful edge by what completes the hand', () => {
    // 5 5 5' 5 5: the pon is either end; only one leaves a hand
    const h = readHand(row("123m456p789s555'55m"));
    expect(h.complete).toBe(true);
    expect(h.groups).toHaveLength(1);
  });
  it('takes a lone sideways tile, or one set apart, as the winning tile', () => {
    expect(readHand(row("123m456p789s2z33z2'z")).win).toBe(12);
    expect(readHand(row('123m456p789s2z 2z 333z')).win).toBe(10);
  });
});

describe('score', () => {
  it('scores a closed ron', () => {
    const r = score('234m456p678s33s67p8p', { riichi: 1 }, '1z').score!;
    expect(r.yaku.map((y) => y.name)).toEqual(expect.arrayContaining(['Riichi', 'Pinfu', 'Tanyao']));
    expect(r.payments.ron).toBe(3900);
  });
  it('counts dora, red fives, and ura only behind a riichi', () => {
    const han = (s: Partial<Situation>) => score('234m406p678s33s67p8p', s, '2s', '1s').score!.han;
    expect(han({})).toBe(5); // tanyao, pinfu, red five, the pair is dora
    expect(han({ riichi: 1 })).toBe(6);
    expect(score('234m406p678s33s67p8p', { riichi: 1 }, '1z', '2s').score!.han).toBe(6);
    expect(score('234m406p678s33s67p8p', {}, '1z', '2s').score!.han).toBe(3);
  });
  it('drops riichi from an open hand and sees the closed kan as closed', () => {
    expect(score("234m678s33s 5'55z 678p", { riichi: 1 }).score!.yaku.map((y) => y.name)).not.toContain('Riichi');
    expect(score('234m678s33s678p _55_z', { riichi: 1 }).score!.yaku.map((y) => y.name)).toContain('Riichi');
  });
  it('says what is wrong', () => {
    expect(score('123m456p789s11z').why).toBe('3 tiles short');
    expect(score("234m 55p 3'12s 333z 678p").why).toBe('No yaku');
    expect(score('123m456p789s1123z1m').why).toBe('Not a winning hand');
    expect(score('11111m456p789s11z1m').why).toContain('only four');
    expect(score("123m456p789s22z1'11z8m").why).toContain('too many');
  });
});

describe('from places in the photo to rows', () => {
  /** a w x h tile at (x,y) in tile units, then the photo turned by `turn` quarter turns and leaned */
  const at = (x: number, y: number, kind: number, side = false, turn = 0, lean = 0): Seen => {
    const [w, h] = side ? [4, 3] : [3, 4];
    let q: Point[] = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    const c = Math.cos(lean), s = Math.sin(lean);
    q = q.map(([a, b]) => [a * c - b * s, a * s + b * c]);
    for (let i = 0; i < turn; i++) q = q.map(([a, b]) => [-b, a] as Point);
    // corners start from the photo's own top left
    q = q.map((_, i) => q[(i - turn + 4) % 4]!);
    return { quad: q.map(([a, b]) => [a * 20, b * 20]) as Quad, kind, red: false, back: false, turn: ((side ? 1 : 0) + turn) % 4, either: false, sure: 1 };
  };
  const scene = (turn = 0, lean = 0) => [
    ...[0, 1, 2, 3, 4].map((i) => at(i * 3, 0, i, false, turn, lean)),
    at(18, 0, 30, false, turn, lean),
    at(21, 1, 30, true, turn, lean),
    at(25, 0, 30, false, turn, lean),
  ];
  for (const turn of [0, 1, 2, 3])
    it(`reads left to right with the photo turned ${turn * 90} degrees and leaning`, () => {
      const r = handRow(scene(turn, 0.12));
      expect(r.map((t) => t.kind)).toEqual([0, 1, 2, 3, 4, 30, 30, 30]);
      expect(r.map((t) => t.side)).toEqual([false, false, false, false, false, false, true, false]);
      expect(r.map((t) => t.gap)).toEqual([false, false, false, false, false, true, false, false]);
    });
  it('slips an added kan tile next to the one it lies on', () => {
    const r = handRow([...scene(), at(21, -2, 30, true)]);
    expect(r.map((t) => t.kind)).toEqual([0, 1, 2, 3, 4, 30, 30, 30, 30]);
    expect(r.filter((t) => t.side)).toHaveLength(2);
  });
  it('finds the hand below a bigger pond and a wall, and the dora above', () => {
    const block = (x: number, y: number, n: number, deep: number, more = {}) => Array.from({ length: n * deep }, (_, i) => ({ ...at(x + (i % n) * 3, y + Math.floor(i / n) * 4, i % 34), ...more }));
    const z = guessZones([...block(20, 10, 6, 3), ...block(10, 40, 15, 2, { back: true }), ...block(12, 55, 13, 1), ...block(55, 56, 1, 1), at(5, 5, 3)], 1600, 1400)!;
    expect(z.hand.y).toBeGreaterThan(0.7);
    expect(z.hand.x * 1600).toBeLessThan(240);
    expect((z.hand.x + z.hand.w) * 1600).toBeGreaterThan(58 * 20);
    expect(z.dora.y + z.dora.h).toBeLessThan(z.hand.y);
  });
  it('says when there is no dora in sight', () => {
    const line = Array.from({ length: 13 }, (_, i) => at(i * 3, 30, i));
    expect(guessZones(line, 1000, 1000)!.found).toBe(false);
    expect(guessZones([...line, at(5, 5, 3)], 1000, 1000)!.found).toBe(true);
    expect(guessZones([...line, { ...at(5, 5, 3), sure: 0.5 }], 1000, 1000)!.found).toBe(false);
  });
  it('keeps the winner a person chose out of the calls', () => {
    const t = row("2'34m 456p 678s 33s 678p");
    expect(readHand(t).groups).toHaveLength(1);
    const h = readHand(t, t[0]!.id);
    expect([h.groups.length, h.win, h.complete]).toEqual([0, 0, true]);
  });
  it('never scores what cannot happen together', () => {
    const names = (s: Partial<Situation>) => score("234p 678p 22s 345s _55_m", s).score!.yaku.map((y) => y.name);
    expect(names({ last: true, kan: true }).filter((n) => /houtei|chankan/i.test(n))).toHaveLength(1);
    expect(names({ tsumo: true, kan: true, riichi: 1, ippatsu: true }).filter((n) => /ippatsu/i.test(n))).toHaveLength(0);
  });
  it('counts a red five face down in a kan', () => {
    const t = row('234p 678p 22s 345s _55_m');
    const han = (red: boolean) => scoreRow(t.map((x, i) => (i === 11 ? { ...x, kind: 4, red } : x)), null, [], [], S).score!.han;
    expect(han(true)).toBe(han(false) + 1);
  });
  it('drops a doubtful loner only when there are tiles to spare', () => {
    const hand = Array.from({ length: 14 }, (_, i) => at(i * 3, 0, i));
    const stray = { ...at(20, 12, 31), sure: 0.4 };
    expect(handRow([...hand, stray])).toHaveLength(14);
    expect(handRow([...hand, { ...stray, sure: 0.9 }])).toHaveLength(15);
    expect(handRow([...hand.slice(1), stray])).toHaveLength(14);
  });
  it('takes a lone back for a plain haku, two for a closed kan', () => {
    const back = (x: number) => ({ ...at(x, 0, 0), back: true });
    expect(handRow([at(0, 0, 1), back(3), at(6, 0, 2)]).map((t) => [t.back, t.kind])).toEqual([[false, 1], [false, 31], [false, 2]]);
    // one back beside three alike, with a tile to spare: a kan too
    const eleven = Array.from({ length: 11 }, (_, i) => at(i * 3, 0, i));
    expect(handRow([...eleven, at(33, 0, 20), at(36, 0, 20), at(39, 0, 20), back(42)])[14]!.back).toBe(true);
    expect(handRow([...eleven.slice(1), at(33, 0, 20), at(36, 0, 20), at(39, 0, 20), back(42)])[13]!.back).toBe(false);
    expect(handRow([back(0), at(3, 0, 5), at(6, 0, 5), back(9)]).map((t) => t.back)).toEqual([true, false, false, true]);
  });
  it('takes the upper line as dora, the lower as ura', () => {
    const d = doraRows([at(0, 0, 5), at(0, 4.2, 9), { ...at(3, 0, 0), back: true }]);
    expect(d.dora.map((t) => t.kind)).toEqual([5]);
    expect(d.ura.map((t) => t.kind)).toEqual([9]);
  });
});
