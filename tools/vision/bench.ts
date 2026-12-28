/**
 * How well does the shipped reader do on photos it never saw? Runs the very
 * code the browser runs, on phone photos of riichi tables whose hands were
 * written down by eye (bench.txt).
 * Run: python bench_photos.py && npx tsx tools/vision/bench.ts [tiles.bin]
 */
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { Nets } from '../../client/src/lib/scan/net';
import { inside, roomy, seeTiles } from '../../client/src/lib/scan/see';
import { handRow, type RowTile } from '../../client/src/lib/scan/hand';
import { guessZones } from '../../client/src/lib/scan/reader';

const DIR = process.env.MJ_WORK ?? `${homedir()}/dev/mahjong-vision/work`;
const model = readFileSync(process.argv[2] ?? new URL('../../client/src/lib/scan/tiles.bin', import.meta.url));
const nets = await Nets.load(model.buffer.slice(model.byteOffset, model.byteOffset + model.length) as ArrayBuffer);
const text = (t: RowTile) => (t.back ? '_' : `${t.red ? 0 : t.kind >= 27 ? t.kind - 26 : (t.kind % 9) + 1}${'mpsz'[Math.min(3, Math.floor(t.kind / 9))]}`) + (t.side ? "'" : '');

/** fewest changes from one row to the other */
function edits(a: string[], b: string[]): number {
  let row = b.map((_, i) => i + 1);
  row.unshift(0);
  a.forEach((x, i) => {
    const next = [i + 1];
    b.forEach((y, j) => next.push(Math.min(next[j]! + 1, row[j + 1]! + 1, row[j]! + (x === y ? 0 : 1))));
    row = next;
  });
  return row[b.length]!;
}

const [part, parts] = (process.env.SHARD ?? '0/1').split('/').map(Number) as [number, number]; // SHARD=0/4: a quarter of it
let nth = 0;
let tiles = 0, wrong = 0, wrongKind = 0, whole = 0, photos = 0, ms = 0;
for (const line of readFileSync(new URL('./bench.txt', import.meta.url), 'utf8').split('\n')) {
  const m = /^(\d+)(?:@([\d.,]+))?: ([^#]+)/.exec(line);
  if (!m || nth++ % parts !== part) continue;
  const f = `${DIR}/bench/${m[1]}.rgba`;
  if (!existsSync(f)) continue;
  const raw = readFileSync(f);
  const w = raw.readUInt32LE(0), h = raw.readUInt32LE(4);
  const data = new Uint8ClampedArray(raw.buffer, raw.byteOffset + 8, w * h * 4);
  const t0 = performance.now();
  const at = m[2]?.split(',').map(Number);
  // the zone as the app proposes it, or as a person would have drawn it
  const z = at ? { x: at[0]!, y: at[1]!, w: at[2]!, h: at[3]! } : guessZones(seeTiles(nets, { w, h, data }, 1024), w, h)?.hand;
  let got: RowTile[] = [];
  if (z) {
    const zone = { x: z.x * w, y: z.y * h, w: z.w * w, h: z.h * h };
    const { x: ox, y: oy, w: zw, h: zh } = roomy(zone, w, h);
    const part = new Uint8ClampedArray(zw * zh * 4);
    for (let y = 0; y < zh; y++) part.set(data.subarray(((y + oy) * w + ox) * 4, ((y + oy) * w + ox + zw) * 4), y * zw * 4);
    got = handRow(inside(seeTiles(nets, { w: zw, h: zh, data: part }), { ...zone, x: zone.x - ox, y: zone.y - oy }));
  }
  ms += performance.now() - t0;
  const want = m[3]!.trim().split(/\s+/);
  const g = got.map(text);
  const e = edits(want, g);
  const bare = (l: string[]) => l.map((x) => x.replace("'", ''));
  const ek = edits(bare(want), bare(g));
  photos++;
  tiles += want.length;
  wrong += e;
  wrongKind += ek;
  if (!e) whole++;
  if (e || process.env.ALL) console.log(`${m[1]!.padStart(3)} ${e} off ${z ? [z.x, z.y, z.w, z.h].map((v) => v.toFixed(2)) : 'no zone'}\n    want ${want.join(' ')}\n    got  ${g.join(' ')}`);
}
console.log(`${photos} photos, ${tiles} tiles: ${((1 - wrongKind / tiles) * 100).toFixed(1)}% of tiles right, ${((1 - wrong / tiles) * 100).toFixed(1)}% with which way they lie; ${whole} hands with nothing to fix; ${Math.round(ms / photos)} ms a photo`);
