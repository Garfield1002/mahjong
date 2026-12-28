/**
 * Hands with a kan, laid every way players lay one: read, and taken as a kan?
 * Run: python bench_kans.py && npx tsx tools/vision/bench-kans.ts
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { Nets } from '../../client/src/lib/scan/net';
import { seeTiles } from '../../client/src/lib/scan/see';
import { handRow, readHand, type RowTile } from '../../client/src/lib/scan/hand';

const DIR = `${process.env.MJ_WORK ?? `${homedir()}/dev/mahjong-vision/work`}/kans`;
const model = readFileSync(process.argv[2] ?? new URL('../../client/src/lib/scan/tiles.bin', import.meta.url));
const nets = await Nets.load(model.buffer.slice(model.byteOffset, model.byteOffset + model.length) as ArrayBuffer);
const text = (t: RowTile) => (t.back ? '_' : `${t.red ? 0 : t.kind >= 27 ? t.kind - 26 : (t.kind % 9) + 1}${'mpsz'[Math.min(3, Math.floor(t.kind / 9))]}`) + (t.side ? "'" : '');
const sum: Record<string, { n: number; tiles: number; kan: number }> = {};
(JSON.parse(readFileSync(`${DIR}/want.json`, 'utf8')) as { way: string; row: string[] }[]).forEach(({ way, row }, i) => {
  const raw = readFileSync(`${DIR}/${i}.rgba`);
  const w = raw.readUInt32LE(0), h = raw.readUInt32LE(4);
  const got = handRow(seeTiles(nets, { w, h, data: new Uint8ClampedArray(raw.buffer, raw.byteOffset + 8, w * h * 4) }, 640));
  const kan = readHand(got).groups.some((g) => g.n === 4);
  const right = got.map(text).join(' ') === row.join(' ');
  const s = (sum[way] ??= { n: 0, tiles: 0, kan: 0 });
  s.n++;
  s.tiles += +right;
  s.kan += +kan;
  if (!right || !kan) console.log(`${i} ${way}${kan ? '' : ': no kan'}\n    want ${row.join(' ')}\n    got  ${got.map(text).join(' ')}`);
});
console.table(sum);
