/** Asks the worker to look at part of a photo. Everything stays on this device. */
import type { Ask } from './worker';
import { middle, sides, type Picture, type Quad } from './image';
import { inside, roomy, type Box, type Seen } from './see';

/** part of the photo, 0-1 */
export interface Zone {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Guess {
  hand: Zone;
  dora: Zone;
  /** false: no dora in sight, its zone is only a place to start from */
  found: boolean;
}

export class Reader {
  private worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  private waiting = new Map<number, { ok: (v: Seen[]) => void; no: (e: Error) => void }>();
  private n = 0;

  constructor() {
    this.worker.onmessage = (e: MessageEvent<{ id: number; ok?: Seen[]; error?: string }>) => {
      const w = this.waiting.get(e.data.id);
      this.waiting.delete(e.data.id);
      if (e.data.error) w?.no(new Error(e.data.error));
      else w?.ok(e.data.ok!);
    };
    this.worker.onerror = () => {
      for (const w of this.waiting.values()) w.no(new Error('the reader stopped'));
      this.waiting.clear();
    };
    this.worker.postMessage('warm'); // fetch the model while the photo is being framed
  }

  private ask(pic: Picture, look: number): Promise<Seen[]> {
    const id = ++this.n;
    return new Promise<Seen[]>((ok, no) => {
      this.waiting.set(id, { ok, no });
      this.worker.postMessage({ id, pic, look } satisfies Ask, [pic.data.buffer as ArrayBuffer]);
    });
  }

  private pixels(photo: HTMLCanvasElement, b: Box): Picture {
    return { w: b.w, h: b.h, data: photo.getContext('2d', { willReadFrequently: true })!.getImageData(b.x, b.y, b.w, b.h).data };
  }

  /** the tiles in a zone, corners in the photo's own pixels */
  async tiles(photo: HTMLCanvasElement, z: Zone, look: number): Promise<Seen[]> {
    const zone = { x: z.x * photo.width, y: z.y * photo.height, w: z.w * photo.width, h: z.h * photo.height };
    const b = roomy(zone, photo.width, photo.height);
    const seen = await this.ask(this.pixels(photo, b), look);
    return inside(seen.map((s) => ({ ...s, quad: s.quad.map(([x, y]) => [x + b.x, y + b.y]) as Quad })), zone);
  }

  /** where the hand and the dora seem to be in a photo that wasn't framed */
  async zones(photo: HTMLCanvasElement): Promise<Guess | null> {
    const pic = this.pixels(photo, { x: 0, y: 0, w: photo.width, h: photo.height });
    return guessZones(await this.ask(pic, 1024), photo.width, photo.height);
  }

  close() {
    this.worker.terminate();
  }
}

/** Tiles that touch are one block; the hand is the long, face-up block nearest the player. */
export function guessZones(seen: Seen[], W: number, H: number): Guess | null {
  const t = seen.map(({ quad: q, back, sure, kind }) => ({ plain: !back && kind !== 31 && sure >= 0.7, c: middle(q), s: Math.max(...sides(q)), q, up: back ? 0 : 1, block: -1 }));
  const blocks: (typeof t)[] = [];
  for (const a of t) {
    if (a.block >= 0) continue;
    const b = [a];
    a.block = blocks.length;
    for (let i = 0; i < b.length; i++)
      for (const o of t)
        if (o.block < 0 && Math.hypot(o.c[0] - b[i]!.c[0], o.c[1] - b[i]!.c[1]) < 1.35 * Math.min(o.s, b[i]!.s) + 0.25 * Math.max(o.s, b[i]!.s)) (o.block = a.block), b.push(o);
    blocks.push(b);
  }
  const box = (b: typeof t) => {
    const xs = b.flatMap((a) => a.q.map((p) => p[0])), ys = b.flatMap((a) => a.q.map((p) => p[1]));
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  };
  const zone = (b: ReturnType<typeof box>, m: number): Zone => {
    const x = Math.max(0, (b.x0 - m) / W), y = Math.max(0, (b.y0 - m) / H);
    return { x, y, w: Math.min(1, (b.x1 + m) / W) - x, h: Math.min(1, (b.y1 + m) / H) - y };
  };
  // the wall is face down: it's nobody's hand
  const shown = (b: typeof t) => b.reduce((a, x) => a + x.up, 0);
  const near = (b: typeof t) => { 
    const k = box(b), w = k.x1 - k.x0, h = k.y1 - k.y0;
    // a hand is one long row; a pond is six wide and a few deep
    return Math.min(shown(b), 14) + (6 * (k.y0 + k.y1)) / 2 / H + 3 * Math.log2(Math.max(w, h) / Math.min(w, h));
  };
  const some = blocks.filter((b) => shown(b) >= b.length / 2);
  if (!some.length) return null;
  const main = some.reduce((a, b) => (near(b) > near(a) ? b : a));
  const m = box(main);
  const size = main.reduce((a, x) => a + x.s, 0) / main.length;
  const wide = m.x1 - m.x0 >= m.y1 - m.y0;
  // calls and the winning tile lie along the same line, a gap away
  const all = { ...m };
  const rest: (typeof t)[] = [];
  for (const b of blocks) {
    if (b === main) continue;
    const k = box(b);
    const lap = wide ? Math.min(k.y1, m.y1) - Math.max(k.y0, m.y0) : Math.min(k.x1, m.x1) - Math.max(k.x0, m.x0);
    const like = b.reduce((a, x) => a + x.s, 0) / b.length / size;
    if (lap > 0.4 * size && b.length <= 9 && shown(b) >= b.length / 2 && like > 0.6 && like < 1.6) {
      all.x0 = Math.min(all.x0, k.x0); all.y0 = Math.min(all.y0, k.y0); all.x1 = Math.max(all.x1, k.x1); all.y1 = Math.max(all.y1, k.y1);
    } else rest.push(b);
  }
  const hand = zone(all, 0.35 * size);
  // The dora: a short block above the hand, few of it face up (more is a pond), one at least plain
  // to read (not a bottle, nor a wall's blank side), all of it in the photo (not the end of a pond).
  const cut = (k: ReturnType<typeof box>) => Math.min(k.x0, k.y0, W - k.x1) < 0.4 * size;
  const d = rest.filter((b) => b.length <= 10 && shown(b) <= 4 && b.some((x) => x.plain) && !cut(box(b)) && box(b).y1 < all.y0 + size * 0.3).sort((a, b) => shown(a) - shown(b))[0];
  const above = Math.max(0.02, hand.y - 0.24);
  if (d && blocks.length <= 6) return { hand, dora: zone(box(d), 0.5 * size), found: true };
  return { hand, found: false, dora: { x: 0.03, y: above, w: 0.4, h: Math.min(0.2, Math.max(0.1, hand.y - above - 0.02)) } };
}
