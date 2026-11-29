<script lang="ts">
  import Tile from './Tile.svelte';
  import type { CalledMeld } from '@mahjong/engine';

  export let melds: CalledMeld[] = [];
  export let size = 18;
  export let owner = 0; // seat that owns these melds, to orient the called tile
  export let reveal = false; // show concealed-kan tiles face-up (win display)
  export let maxWidth = 0; // if set, melds wrap (e.g. 2 per row) instead of running wide

  $: h = Math.round(size * (4 / 3));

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

{#if melds.length}
  <div class="melds" style="--h:{h}px{maxWidth ? `;max-width:${maxWidth}px` : ''}">
    {#each melds as m, mi (mi)}
      <div class="meld">
        {#each cells(m) as c, i (i)}
          {#if c.side}
            <span class="side" style="width:{h}px;height:{size}px"><Tile kind={c.kind} {size} rotate={90} /></span>
          {:else}
            <Tile kind={c.kind} {size} back={c.back} />
          {/if}
        {/each}
      </div>
    {/each}
  </div>
{/if}

<style>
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
