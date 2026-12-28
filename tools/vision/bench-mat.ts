/**
 * Does the print on a mat pass for tiles? Counts what the shipped reader sees on
 * bare pieces of a mat, and on made-up hands lying on it.
 * Run: python bench_mat.py top.png && npx tsx tools/vision/bench-mat.ts [tiles.bin]
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { Nets } from '../../client/src/lib/scan/net';
import { seeTiles } from '../../client/src/lib/scan/see';
import { middle } from '../../client/src/lib/scan/image';

const DIR = `${process.env.MJ_WORK ?? `${homedir()}/dev/mahjong-vision/work`}/mat/`;
const model = readFileSync(process.argv[2] ?? new URL('../../client/src/lib/scan/tiles.bin', import.meta.url));
const nets = await Nets.load(model.buffer.slice(model.byteOffset, model.byteOffset + model.length) as ArrayBuffer);
const truth = JSON.parse(readFileSync(`${DIR}truth.json`, 'utf8')) as Record<string, [number, number, number, number][]>;
const [part, parts] = (process.env.SHARD ?? '0/1').split('/').map(Number) as [number, number]; // SHARD=0/4: a quarter of it
const RED = [4, 13, 22];
const sum = { bare: { zones: 0, clean: 0, ghosts: 0 }, hands: { zones: 0, clean: 0, ghosts: 0, tiles: 0, found: 0, right: 0 } };
const as: Record<string, number> = {};
for (const [i, want] of Object.entries(truth)) {
  if (Number(i) % parts !== part) continue;
  const raw = readFileSync(`${DIR}${i}.rgba`);
  const w = raw.readUInt32LE(0), h = raw.readUInt32LE(4);
  const seen = seeTiles(nets, { w, h, data: new Uint8ClampedArray(raw.buffer, raw.byteOffset + 8, w * h * 4) });
  const left = new Set(want);
  let ghosts = 0;
  for (const s of seen) {
    const [x, y] = middle(s.quad);
    const t = [...left].find((t) => Math.hypot(t[0] - x, t[1] - y) < 0.4 * t[2]);
    if (!t) {
      ghosts++;
      const k = s.back ? 'back' : `${s.kind >= 27 ? s.kind - 26 : (s.kind % 9) + 1}${'mpsz'[Math.floor(s.kind / 9)]}`;
      as[k] = (as[k] ?? 0) + 1;
      continue;
    }
    left.delete(t);
    sum.hands.found++;
    if (t[3] === 37 ? s.back : t[3] >= 34 ? s.red && s.kind === RED[t[3] - 34] : !s.back && !s.red && s.kind === t[3]) sum.hands.right++;
  }
  const c = Number(i) < 60 ? sum.bare : sum.hands;
  c.zones++;
  c.ghosts += ghosts;
  if (!ghosts) c.clean++;
  sum.hands.tiles += want.filter((t) => t[3] !== 38).length;
}
console.log(JSON.stringify(sum), JSON.stringify(as));
