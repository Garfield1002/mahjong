/**
 * Runs the tile reader's two small nets, on this device: no library, just a
 * few loops in WebAssembly (tools/vision/wasm/nn.c) and the weights made by
 * tools/vision/export.py. Images are height x width x channels.
 */
import { SIMD, PLAIN } from './kernels';

type Conv = [kind: 'c1' | 'c3' | 'dw' | 'out' | 'all', x: number, y: number, ci: number, co: number, stride: number, w: number, scale: number, bias: number];
type Op = Conv | ['add', x: number, y: number, b: number] | ['up', x: number, y: number];

interface Kernels {
  mul(x: number, n: number, ci: number, w: number, b: number, co: number, y: number, act: number): void;
  patches(x: number, h: number, w: number, c: number, stride: number, y0: number, rows: number, t: number): void;
  depthwise(x: number, h: number, w: number, c: number, stride: number, k: number, b: number, y: number): void;
  add(a: number, b: number, n: number, y: number): void;
  up2(x: number, h: number, w: number, c: number, y: number): void;
}
interface Slot {
  at: number;
  h: number;
  w: number;
  c: number;
}
export interface Output {
  h: number;
  w: number;
  /** numbers per pixel (a few unused ones pad the end) */
  c: number;
  data: Float32Array;
}

const pad8 = (n: number) => (n + 7) & ~7;
const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export class Nets {
  private memory = new WebAssembly.Memory({ initial: 64 });
  private k!: Kernels;
  private top = 65536; // the first page is the kernels' own
  private classes: string[] = [];
  private ops: Record<'find' | 'read', Op[]> = { find: [], read: [] };
  /** where each op's unpacked weights sit */
  private at = new Map<Op, { w: number; b: number }>();

  static async load(model: ArrayBuffer): Promise<Nets> {
    const n = new Nets();
    const imports = { env: { memory: n.memory } };
    let inst: WebAssembly.Instance;
    try {
      inst = (await WebAssembly.instantiate(bytes(SIMD), imports)).instance;
    } catch {
      inst = (await WebAssembly.instantiate(bytes(PLAIN), imports)).instance; // older phones: slower, same answers
    }
    n.k = inst.exports as unknown as Kernels;
    n.unpack(model);
    return n;
  }

  private alloc(floats: number): number {
    const at = this.top;
    this.top = (at + floats * 4 + 15) & ~15;
    const short = this.top - this.memory.buffer.byteLength;
    if (short > 0) this.memory.grow(Math.ceil(short / 65536));
    return at;
  }

  private unpack(model: ArrayBuffer) {
    const len = new DataView(model).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(model, 4, len))) as { classes: string[]; find: Op[]; read: Op[] };
    const base = 4 + len;
    this.classes = head.classes;
    this.ops = { find: head.find, read: head.read };
    for (const op of [...head.find, ...head.read]) {
      if (op[0] === 'add' || op[0] === 'up') continue;
      const [kind, , , ci, co0, , w0, s0, b0] = op;
      const co = pad8(co0);
      const rows = kind === 'c3' ? 9 * ci : kind === 'dw' ? 9 : ci;
      const q = new Int8Array(model, base + w0, rows * co);
      const scale = new Float32Array(model, base + s0, co);
      const w = this.alloc(rows * co);
      const b = this.alloc(co);
      new Float32Array(this.memory.buffer, b, co).set(new Float32Array(model, base + b0, co));
      const out = new Float32Array(this.memory.buffer, w, rows * co);
      if (kind === 'dw') for (let i = 0; i < q.length; i++) out[i] = q[i]! * scale[i % co]!;
      else for (let i = 0; i < q.length; i++) out[i] = q[i]! * scale[Math.floor(i / (8 * rows)) * 8 + (i & 7)]!;
      this.at.set(op, { w, b });
    }
  }

  /** `rgba` is a canvas's pixels; sides must be multiples of 32 */
  run(net: 'find' | 'read', rgba: ArrayLike<number>, h: number, w: number): Output {
    const mark = this.top;
    const x = this.alloc(h * w * 3);
    const f = new Float32Array(this.memory.buffer, x, h * w * 3);
    for (let i = 0, j = 0; j < f.length; i += 4, j += 3) {
      f[j] = rgba[i + 2]! / 127.5 - 1; // blue first, as it was trained
      f[j + 1] = rgba[i + 1]! / 127.5 - 1;
      f[j + 2] = rgba[i]! / 127.5 - 1;
    }
    const slots: Slot[] = [{ at: x, h, w, c: 3 }];
    let last = slots[0]!;
    for (const op of this.ops[net]) {
      const a = slots[op[1]]!;
      if (op[0] === 'add') {
        last = { ...a, at: this.alloc(a.h * a.w * a.c) };
        this.k.add(a.at, slots[op[3]]!.at, a.h * a.w * a.c, last.at);
      } else if (op[0] === 'up') {
        last = { at: this.alloc(4 * a.h * a.w * a.c), h: 2 * a.h, w: 2 * a.w, c: a.c };
        this.k.up2(a.at, a.h, a.w, a.c, last.at);
      } else {
        const [kind, , , ci, co, stride] = op;
        const c = pad8(co);
        const p = this.at.get(op)!;
        const [oh, ow] = kind === 'all' ? [1, 1] : [Math.ceil(a.h / stride), Math.ceil(a.w / stride)];
        last = { at: this.alloc(oh * ow * c), h: oh, w: ow, c };
        if (kind === 'dw') this.k.depthwise(a.at, a.h, a.w, c, stride, p.w, p.b, last.at);
        else if (kind === 'c3') {
          const m = this.top;
          const t = this.alloc(ow * 9 * ci);
          for (let y = 0; y < oh; y++) {
            this.k.patches(a.at, a.h, a.w, ci, stride, y, 1, t);
            this.k.mul(t, ow, 9 * ci, p.w, p.b, c, last.at + y * ow * c * 4, 1);
          }
          this.top = m;
        } else this.k.mul(a.at, oh * ow, ci, p.w, p.b, c, last.at, kind === 'c1' ? 1 : 0);
      }
      slots[op[2]] = last;
    }
    const data = new Float32Array(this.memory.buffer, last.at, last.h * last.w * last.c).slice();
    this.top = mark;
    return { h: last.h, w: last.w, c: last.c, data };
  }

  get classNames(): readonly string[] {
    return this.classes;
  }
}
