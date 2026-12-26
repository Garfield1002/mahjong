/** The reader, off the main thread so the page never stalls. */
import { Nets } from './net';
import { seeTiles } from './see';
import MODEL from './tiles.bin?url';
import type { Picture } from './image';

export interface Ask {
  id: number;
  pic: Picture;
  /** how large to make its long side when first looked at */
  look: number;
}

let nets: Promise<Nets> | null = null;
const load = async () => {
  const r = await fetch(MODEL);
  if (!r.ok) throw new Error(`model: ${r.status}`);
  return Nets.load(await r.arrayBuffer());
};

self.onmessage = async (e: MessageEvent<Ask | 'warm'>) => {
  try {
    const n = await (nets ??= load());
    if (e.data === 'warm') return;
    const { id, pic, look } = e.data;
    self.postMessage({ id, ok: seeTiles(n, pic, look) });
  } catch (err) {
    nets = null; // a dropped download can be tried again
    if (e.data !== 'warm') self.postMessage({ id: e.data.id, error: String(err) });
  }
};
