import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Nets } from './net';
import { resize, straighten, type Quad } from './image';
import fixture from './net.fixture.json';

const model = readFileSync(new URL('./tiles.bin', import.meta.url));
const load = () => Nets.load(model.buffer.slice(model.byteOffset, model.byteOffset + model.length) as ArrayBuffer);
const rgba = (w: number, h: number) => {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * fixture.w + x) * 3, o = (y * w + x) * 4;
      out[o] = fixture.bgr[i + 2]!;
      out[o + 1] = fixture.bgr[i + 1]!;
      out[o + 2] = fixture.bgr[i]!;
    }
  return out;
};

describe('the nets in the browser', () => {
  it('give what they gave in training (weights are rounded to 8 bits)', async () => {
    const nets = await load();
    for (let round = 0; round < 2; round++) {
      const f = nets.run('find', rgba(fixture.w, fixture.h), fixture.h, fixture.w);
      expect([f.h, f.w]).toEqual([fixture.h / 8, fixture.w / 8]);
      let off = 0;
      for (let i = 0; i < f.h * f.w; i++) for (let c = 0; c < 9; c++) off += Math.abs(f.data[i * f.c + c]! - fixture.find[i * 9 + c]!);
      expect(off / fixture.find.length).toBeLessThan(0.15);
      const r = nets.run('read', rgba(64, 64), 64, 64);
      const d = fixture.read.map((v, i) => Math.abs(v - r.data[i]!));
      expect(d.reduce((a, b) => a + b) / d.length).toBeLessThan(0.15);
    }
  });
});

describe('pixels', () => {
  const pic = { w: 40, h: 20, data: new Uint8ClampedArray(3200) };
  for (let i = 0; i < 800; i++) pic.data.set([(i % 40) * 6, Math.floor(i / 40) * 12, 50, 255], i * 4);
  it('scales by area and pads', () => {
    const r = resize(pic, 20, 10, 32, 32);
    expect([r.w, r.h]).toEqual([32, 32]);
    expect(r.data[4 * 5]).toBe(63); // columns 10 and 11
    expect(r.data[4 * 25]).toBe(0);
  });
  it('straightens a slanted face', () => {
    const q: Quad = [[10, 5], [30, 5], [30, 15], [10, 15]];
    const r = straighten(pic, q, 10, 0);
    expect(r.data[0]).toBeGreaterThan(55);
    expect(r.data[0]).toBeLessThan(70);
    expect(r.data[4 * 9]).toBeGreaterThan(165);
  });
});
