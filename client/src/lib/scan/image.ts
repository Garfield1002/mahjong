/** Plain pixel work for the tile reader, so it runs the same in a worker and in tests. */

export interface Picture {
  w: number;
  h: number;
  /** r g b a, row by row (a canvas's getImageData) */
  data: Uint8ClampedArray | Uint8Array;
}
export type Point = [x: number, y: number];
/** a face's corners, clockwise from the picture's own top left */
export type Quad = [Point, Point, Point, Point];

/** For each output pixel along one side: the source pixels it covers and how much. */
function spans(from: number, to: number) {
  const k = from / to;
  return Array.from({ length: to }, (_, i) => {
    if (k <= 1) {
      // enlarging: between the two nearest
      const c = Math.min(from - 1, Math.max(0, (i + 0.5) * k - 0.5));
      const a = Math.floor(c);
      return { a, w: a + 1 < from ? [1 - (c - a), c - a] : [1] };
    }
    const lo = i * k;
    const hi = Math.min(from, lo + k);
    const a = Math.floor(lo);
    const w: number[] = [];
    for (let j = a; j < hi - 1e-6; j++) w.push((Math.min(hi, j + 1) - Math.max(lo, j)) / k);
    return { a, w };
  });
}

/** Scaled to w x h and laid on a black W x H (the net wants sides in 32s). */
export function resize(p: Picture, w: number, h: number, W = w, H = h): Picture {
  const xs = spans(p.w, w);
  const ys = spans(p.h, h);
  const mid = new Float32Array(w * p.h * 3);
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < w; x++) {
      const { a, w: ws } = xs[x]!;
      let r = 0, g = 0, b = 0;
      for (let j = 0, i = (y * p.w + a) * 4; j < ws.length; j++, i += 4) {
        const k = ws[j]!;
        r += k * p.data[i]!;
        g += k * p.data[i + 1]!;
        b += k * p.data[i + 2]!;
      }
      const o = (y * w + x) * 3;
      mid[o] = r;
      mid[o + 1] = g;
      mid[o + 2] = b;
    }
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < h; y++) {
    const { a, w: ws } = ys[y]!;
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0;
      for (let j = 0, i = (a * w + x) * 3; j < ws.length; j++, i += w * 3) {
        const k = ws[j]!;
        r += k * mid[i]!;
        g += k * mid[i + 1]!;
        b += k * mid[i + 2]!;
      }
      const o = (y * W + x) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }
  return { w: W, h: H, data };
}

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const middle = (q: Quad): Point => [(q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4];
/** a face's size across and down the picture */
export const sides = (q: Quad): [number, number] => [(dist(q[0], q[1]) + dist(q[3], q[2])) / 2, (dist(q[0], q[3]) + dist(q[1], q[2])) / 2];

/** Straighten a face into a size x size square, with `margin` of it to spare around the edge. */
export function straighten(p: Picture, q: Quad, size: number, margin: number): Picture {
  // the square-to-quad projection (Heckbert)
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
  const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
  const [sw, sh] = sides(q);
  const n = Math.max(1, Math.min(8, Math.round(((Math.min(sw, sh) * (1 + 2 * margin)) / size) * 1.0)));
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let r = 0, gg = 0, bb = 0;
      for (let k = 0; k < n * n; k++) {
        const u = ((x + ((k % n) + 0.5) / n) / size) * (1 + 2 * margin) - margin;
        const v = ((y + (Math.floor(k / n) + 0.5) / n) / size) * (1 + 2 * margin) - margin;
        const z = g * u + h * v + 1;
        const px = Math.min(p.w - 1.001, Math.max(0, (a * u + b * v + x0) / z - 0.5));
        const py = Math.min(p.h - 1.001, Math.max(0, (d * u + e * v + y0) / z - 0.5));
        const ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy;
        const i = (iy * p.w + ix) * 4, j = i + p.w * 4;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
        r += w00 * p.data[i]! + w10 * p.data[i + 4]! + w01 * p.data[j]! + w11 * p.data[j + 4]!;
        gg += w00 * p.data[i + 1]! + w10 * p.data[i + 5]! + w01 * p.data[j + 1]! + w11 * p.data[j + 5]!;
        bb += w00 * p.data[i + 2]! + w10 * p.data[i + 6]! + w01 * p.data[j + 2]! + w11 * p.data[j + 6]!;
      }
      const o = (y * size + x) * 4, m = n * n;
      data[o] = r / m;
      data[o + 1] = gg / m;
      data[o + 2] = bb / m;
      data[o + 3] = 255;
    }
  return { w: size, h: size, data };
}
