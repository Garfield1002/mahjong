/** Small zones, as for the dora: each tile of the bench photos alone in a zone drawn tight, loose and wide round it. */
import { readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { Nets } from '../../client/src/lib/scan/net';
import { inside, roomy, seeTiles } from '../../client/src/lib/scan/see';
import { middle, sides } from '../../client/src/lib/scan/image';

const DIR = `${process.env.MJ_WORK ?? `${homedir()}/dev/mahjong-vision/work`}/bench/`;
const model = readFileSync(process.argv[2] ?? new URL('../../client/src/lib/scan/tiles.bin', import.meta.url));
const nets = await Nets.load(model.buffer.slice(model.byteOffset, model.byteOffset + model.length) as ArrayBuffer);
const score = new Map<number, [number, number]>();
const [part, parts] = (process.env.SHARD ?? '0/1').split('/').map(Number) as [number, number]; // SHARD=0/4: a quarter of it
for (const [nth, f] of readdirSync(DIR).entries()) {
  if (nth % parts !== part) continue;
  const raw = readFileSync(DIR + f);
  const w = raw.readUInt32LE(0), h = raw.readUInt32LE(4);
  const data = new Uint8ClampedArray(raw.buffer, raw.byteOffset + 8, w * h * 4);
  const all = seeTiles(nets, { w, h, data }, 1024).filter((t) => t.sure > 0.85 && !t.back);
  for (const t of all.filter((_, i) => i % 5 === 0))
    for (const m of [0.1, 0.5, 1.5, 3]) {
      const [cx, cy] = middle(t.quad), s = Math.max(...sides(t.quad)) * (0.5 + m);
      const z = { x: cx - s, y: cy - s, w: 2 * s, h: 2 * s };
      const { x: x0, y: y0, w: zw, h: zh } = roomy(z, w, h);
      const part = new Uint8ClampedArray(zw * zh * 4);
      for (let y = 0; y < zh; y++) part.set(data.subarray(((y + y0) * w + x0) * 4, ((y + y0) * w + x0 + zw) * 4), y * zw * 4);
      const hit = inside(seeTiles(nets, { w: zw, h: zh, data: part }, 384), { ...z, x: z.x - x0, y: z.y - y0 }).find((u) => Math.hypot(middle(u.quad)[0] + x0 - cx, middle(u.quad)[1] + y0 - cy) < s * 0.4 / (0.5 + m));
      const c = score.get(m) ?? [0, 0];
      c[0] += hit?.kind === t.kind && hit.red === t.red ? 1 : 0;
      c[1]++;
      score.set(m, c);
    }
}
for (const [m, [a, n]] of score) console.log(`${m} tiles of room: ${a} of ${n} read the same`);
