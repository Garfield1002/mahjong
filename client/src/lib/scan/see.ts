/** From a zone of the photo to the tiles in it: find the faces, then read each one. */
import type { Nets, Output } from './net';
import { middle, resize, sides, straighten, type Picture, type Point, type Quad } from './image';

export interface Seen {
  quad: Quad;
  kind: number;
  red: boolean;
  /** face down */
  back: boolean;
  /** quarter turns clockwise from upright, as seen in the photo */
  turn: number;
  /** the face looks the same upside down: turn is only sideways or not */
  either: boolean;
  /** 0-1: how sure of the tile */
  sure: number;
}

const STRIDE = 8;
const FACE = 64;
const MARGIN = 0.06;
const BACK = 37;
const OTHER = 38;
const FIVES = [4, 13, 22];
/** upside down, these look the same (1p 2p 4p 5p 8p 9p, 2s 4s 5s 6s 8s 9s, haku) */
export const EITHER = new Set([9, 10, 12, 13, 16, 17, 19, 21, 22, 23, 25, 26, 31]);

function corners(o: Output, threshold: number): { p: number; quad: Quad }[] {
  const at = (y: number, x: number) => (y < 0 || x < 0 || y >= o.h || x >= o.w ? -Infinity : o.data[(y * o.w + x) * o.c]!);
  const logit = Math.log(threshold / (1 - threshold));
  const found: { p: number; quad: Quad }[] = [];
  for (let y = 0; y < o.h; y++)
    for (let x = 0; x < o.w; x++) {
      const v = at(y, x);
      if (v < logit) continue;
      let top = true;
      for (let k = 0; k < 9 && top; k++) top = at(y + Math.floor(k / 3) - 1, x + (k % 3) - 1) <= v;
      if (!top) continue;
      const i = (y * o.w + x) * o.c + 1;
      const pt = (k: number): Point => [o.data[i + 2 * k]! * STRIDE + x * STRIDE + STRIDE / 2, o.data[i + 2 * k + 1]! * STRIDE + y * STRIDE + STRIDE / 2];
      found.push({ p: 1 / (1 + Math.exp(-v)), quad: [pt(0), pt(1), pt(2), pt(3)] });
    }
  found.sort((a, b) => b.p - a.p);
  const kept: typeof found = [];
  for (const f of found) {
    const [cx, cy] = middle(f.quad);
    const clash = kept.some((k) => {
      const [x, y] = middle(k.quad);
      return Math.hypot(x - cx, y - cy) < 0.5 * Math.min(...sides(f.quad), ...sides(k.quad));
    });
    if (!clash) kept.push(f);
  }
  return kept;
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0;
const in32 = (n: number) => Math.max(32, Math.ceil(n / 32) * 32);

/** The corners of every face, in the picture's pixels. */
export function findFaces(nets: Nets, pic: Picture, look = 640, threshold = 0.35): { p: number; quad: Quad }[] {
  const long = Math.max(pic.w, pic.h);
  const go = (s: number) => {
    const w = Math.max(1, Math.round(pic.w * s)), h = Math.max(1, Math.round(pic.h * s));
    const a = resize(pic, w, h, in32(w), in32(h));
    const kx = pic.w / w, ky = pic.h / h;
    return corners(nets.run('find', a.data, a.h, a.w), threshold).map((f) => ({ p: f.p, quad: f.quad.map(([x, y]) => [x * kx, y * ky]) as Quad }));
  };
  const size = (f: { quad: Quad }[], s: number) => median(f.map((x) => Math.min(...sides(x.quad)))) * s;
  const cap = Math.min(1600 / long, 2);
  let s = Math.min(look / long, cap);
  let found = go(s);
  // the tiles may fill the zone, or be small in it: keep the size at which most of the picture is tiles
  // (seen too close, the circles on a face pass for little tiles)
  const worth = (f: { p: number; quad: Quad }[]) => f.reduce((a, x) => a + Math.max(0, x.p - 0.3) * sides(x.quad)[0] * sides(x.quad)[1], 0);
  for (const k of look > 500 && found.length > 4 ? [] : [0.5, 0.25, 2]) {
    const s2 = Math.min((look * k) / long, cap);
    const f = go(s2);
    if (worth(f) > worth(found) * 1.05) (found = f), (s = s2);
  }
  if (!found.length) return found;
  // look again with the tiles at the size the net knows best, twice: a face is one both looks agree on, or one is sure of
  const best = Math.min((s * 38) / size(found, s), cap);
  const near = go(best);
  if (near.length < found.length * 0.7) return found;
  return agree(near, go(Math.min(best * 1.22, cap)));
}

/** Two looks at one picture, made one. */
function agree(a: { p: number; quad: Quad }[], b: { p: number; quad: Quad }[]): { p: number; quad: Quad }[] {
  const out: { p: number; quad: Quad }[] = [];
  const left = new Set(b);
  for (const f of a) {
    const [x, y] = middle(f.quad);
    const s = Math.min(...sides(f.quad));
    const g = [...left].find((o) => Math.hypot(middle(o.quad)[0] - x, middle(o.quad)[1] - y) < 0.35 * s);
    if (g) {
      left.delete(g);
      out.push({ p: (f.p + g.p) / 2, quad: f.quad.map((c, i) => [(c[0] + g.quad[i]![0]) / 2, (c[1] + g.quad[i]![1]) / 2]) as Quad });
    } else out.push({ p: f.p / 2, quad: f.quad });
  }
  for (const g of left) out.push({ p: g.p / 2, quad: g.quad });
  // one look may have cut a face in two: the likelier reading wins
  out.sort((x, y) => y.p - x.p);
  const kept: typeof out = [];
  for (const f of out) {
    if (f.p < 0.3) break;
    const [x, y] = middle(f.quad);
    if (kept.every((k) => Math.hypot(middle(k.quad)[0] - x, middle(k.quad)[1] - y) > 0.55 * Math.min(...sides(f.quad), ...sides(k.quad)))) kept.push(f);
  }
  return kept;
}

function softmax(v: ArrayLike<number>, from: number, to: number): number[] {
  let top = -Infinity;
  for (let i = from; i < to; i++) top = Math.max(top, v[i]!);
  const e: number[] = [];
  for (let i = from; i < to; i++) e.push(Math.exp(v[i]! - top));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / sum);
}

export function readFace(nets: Nets, pic: Picture, quad: Quad): Omit<Seen, 'quad'> & { other: number } {
  // read it twice, cut a little tighter and a little wider
  const [o, o2] = [MARGIN - 0.02, MARGIN + 0.03].map((m) => nets.run('read', straighten(pic, quad, FACE, m).data, FACE, FACE).data) as [Float32Array, Float32Array];
  for (let i = 0; i < o.length; i++) o[i] = (o[i]! + o2[i]!) / 2;
  const n = nets.classNames.length;
  const p = softmax(o, 0, n);
  const t = softmax(o, n, n + 4);
  let c = 0;
  p.forEach((v, i) => v > p[c]! && (c = i));
  const red = c >= 34 && c < 37;
  const kind = red ? FIVES[c - 34]! : c;
  const either = EITHER.has(kind) || c >= BACK;
  let turn = 0;
  if (either) turn = t[1]! + t[3]! > t[0]! + t[2]! ? 1 : 0;
  else t.forEach((v, i) => v > t[turn]! && (turn = i));
  return { kind: c >= BACK ? 0 : kind, red, back: c === BACK, turn, either, sure: p[c]!, other: p[OTHER]! };
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** A zone (in pixels) with some of what's round it: a tile cut by the frame can't be found. */
export function roomy(z: Box, W: number, H: number): Box {
  const m = 0.4 * Math.min(z.w, z.h);
  const x = Math.max(0, Math.round(z.x - m)), y = Math.max(0, Math.round(z.y - m));
  return { x, y, w: Math.max(8, Math.min(W, Math.round(z.x + z.w + m)) - x), h: Math.max(8, Math.min(H, Math.round(z.y + z.h + m)) - y) };
}
/** the tiles of the zone itself: their middle is inside it */
export const inside = (seen: Seen[], z: Box): Seen[] =>
  seen.filter(({ quad }) => {
    const [x, y] = middle(quad);
    return x >= z.x && y >= z.y && x <= z.x + z.w && y <= z.y + z.h;
  });

export function seeTiles(nets: Nets, pic: Picture, look = 640): Seen[] {
  const out: Seen[] = [];
  for (const { p, quad } of findFaces(nets, pic, look)) {
    const { other, ...r } = readFace(nets, pic, quad);
    if (other > 0.5 || r.sure * p < 0.15) continue;
    out.push({ ...r, quad });
  }
  // a haku, a 1p or a back says nothing of its turn: go by its shape next to the others'
  const plain = (s: Seen) => s.back || s.kind === 31 || s.kind === 9;
  const tall = (s: Seen) => { const [a, b] = sides(s.quad); return Math.log(b / a); };
  const up = out.filter((s) => !plain(s) && s.turn % 2 === 0).map(tall);
  const side = out.filter((s) => !plain(s) && s.turn % 2 === 1).map(tall);
  if (up.length || side.length) {
    // a face is 3:4, so turning it moves the log ratio by about 2 log(4/3)
    const u = up.length ? median(up) : median(side) + 0.56;
    const d = side.length ? median(side) : u - 0.56;
    for (const s of out) if (plain(s)) s.turn = Math.abs(tall(s) - u) <= Math.abs(tall(s) - d) ? 0 : 1;
  } else for (const s of out) s.turn = tall(s) >= 0 ? 0 : 1;
  return out;
}
