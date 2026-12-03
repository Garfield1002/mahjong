<script lang="ts">
  import Tile from './Tile.svelte';
  import type { CalledMeld } from '@mahjong/engine';

  export let melds: CalledMeld[] = [];
  export let size = 18;
  export let owner = 0; // seat that owns these melds, to orient the called tile
  export let reveal = false; // show concealed-kan tiles face-up (win display)
  export let maxWidth = 0; // if set, melds wrap (e.g. 2 per row) instead of running wide
  /** fill the space left beside the pond, shrinking the tiles until every meld fits
   *  (four calls on a phone don't fit at full size: the last one fell off the mat) */
  export let fit = false;

  let boxW = 0;
  let boxH = 0;
  /** the gap between melds: tighter as the tiles shrink */
  const gapAt = (s: number) => (fit ? Math.max(2, Math.min(6, Math.round(s * 0.3))) : 6);
  /** does this many px per tile fit all the melds into the box? */
  function fitsAt(s: number, w: number, hgt: number): boolean {
    const hh = Math.round(s * (4 / 3));
    const g = gapAt(s);
    let rows = 1;
    let x = 0;
    for (const m of melds) {
      const cs = cells(m);
      const mw = cs.reduce((a, c) => a + (c.side ? hh : s), 0) + (cs.length - 1);
      if (x && x + g + mw > w) rows++, (x = mw);
      else x += (x ? g : 0) + mw;
    }
    return rows * hh + (rows - 1) * g <= hgt;
  }
  $: tile = (() => {
    if (!fit || !boxW || !boxH) return size;
    for (let s = size; s > Math.max(8, Math.floor(size * 0.5)); s--) if (fitsAt(s, boxW, boxH)) return s;
    return Math.max(8, Math.floor(size * 0.5));
  })();
  $: h = Math.round(tile * (4 / 3));

  interface Cell { kind: number; side: boolean; back?: boolean }

  // Build the display cells for a meld. The called tile is rotated sideways and
  // placed to show where it came from: left = from the player on the left
  // (kamicha), middle = across (toimen), right = from the right (shimocha).
  function cells(m: CalledMeld): Cell[] {
    if (m.type === 'ankan') {
      return m.tiles.map((k, i) => ({ kind: k, side: false, back: !reveal && (i === 0 || i === 3) }));
    }
    if (m.from === undefined || m.takenKind === undefined) {
      return m.tiles.map((k) => ({ kind: k, side: false }));
    }
    const rel = (m.from - owner + 4) % 4; // 3=left, 2=across, 1=right
    const n = m.tiles.length;
    const pos = rel === 3 ? 0 : rel === 1 ? n - 1 : 1; // left / middle / right
    // the other tiles (everything but one instance of the called kind), ascending
    const rest = [...m.tiles];
    rest.splice(rest.indexOf(m.takenKind), 1);
    const out: Cell[] = [];
    let ri = 0;
    for (let i = 0; i < n; i++) {
      if (i === pos) out.push({ kind: m.takenKind, side: true });
      else out.push({ kind: rest[ri++]!, side: false });
    }
    return out;
  }
</script>

<!-- (a box only when fitting; otherwise it lays out as if it weren't there) -->
<div class:fitbox={fit} class:plain={!fit} bind:clientWidth={boxW} bind:clientHeight={boxH}>
{#if melds.length}
  <div class="melds" style="--h:{h}px;gap:{gapAt(tile)}px{maxWidth && !fit ? `;max-width:${maxWidth}px` : ''}">
    {#each melds as m, mi (mi)}
      <div class="meld">
        {#each cells(m) as c, i (i)}
          {#if c.side}
            <span class="side" style="width:{h}px;height:{tile}px"><Tile kind={c.kind} size={tile} rotate={90} /></span>
          {:else}
            <Tile kind={c.kind} size={tile} back={c.back} />
          {/if}
        {/each}
      </div>
    {/each}
  </div>
{/if}
</div>

<style>
  .plain {
    display: contents;
  }
  .fitbox {
    flex: 1 1 0;
    min-width: 0;
    align-self: stretch;
    display: flex;
    /* the melds sit by the pond, from the top, as before */
    justify-content: flex-start;
    align-items: flex-start;
  }
  .melds {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    justify-content: center;
    align-items: flex-end;
  }
  .meld {
    display: flex;
    align-items: flex-end;
    gap: 1px;
  }
  .side {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    line-height: 0;
    flex: none;
  }
</style>
