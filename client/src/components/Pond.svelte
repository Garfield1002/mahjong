<script lang="ts">
  import Tile from './Tile.svelte';
  import type { Discard } from '@mahjong/engine';

  export let discards: Discard[] = [];
  export let size = 24;
  export let cols = 6; // tiles per row before wrapping
  /** this seat made the latest discard on the table: its last tile sits big
   *  beside the grid until the next discard, then settles into its slot */
  export let latest = false;
  /** keep the big tile's column even when empty, so the melds beside the pond
   *  don't shrink and grow back with every discard */
  export let reserve = false;
  /** indices of discards that keep you furiten (a red sheen) */
  export let furi: Set<number> = new Set();

  $: tw = size;
  $: th = Math.round(size * (4 / 3));
  // explicit rows of `cols`: the riichi tile lies sideways and makes its row a
  // little wider, as on a real table, instead of bumping a tile to the next row
  // the newest discard (unless already called away) is held out of the grid, big
  $: bigIdx = latest && discards.length && discards[discards.length - 1]!.calledBy === undefined ? discards.length - 1 : -1;
  $: big = bigIdx >= 0 ? discards[bigIdx]! : null;
  $: grid = bigIdx >= 0 ? discards.slice(0, bigIdx) : discards;
  $: rows = Array.from({ length: Math.ceil(grid.length / cols) }, (_, i) => grid.slice(i * cols, (i + 1) * cols));
  // ~2¼ rows tall: reads at a glance on a phone, still inside the 3-row bar
  $: bigSize = Math.round(size * 1.7);
  // the tile that just left the big spot shrinks into its slot
  let shown = -1;
  let settled = -1;
  $: if (settled >= discards.length) settled = -1; // a new hand
  $: if (bigIdx !== shown) {
    // (a called tile just leaves: no settle on the greyed one)
    if (shown >= 0 && bigIdx !== shown && discards[shown] && discards[shown]!.calledBy === undefined) settled = shown;
    shown = bigIdx;
  }
</script>

<!-- The whole play area is rotated as a unit by the parent, so tiles don't
     rotate individually here (except the sideways riichi tile). -->
<div class="pond" style="--tw:{tw}px;--th:{th}px">
  <div class="grid">
  {#each rows as row, r}
    <div class="prow">
      {#each row as d, i}
        {@const settle = r * cols + i === settled}
        {#if d.riichi}
          <div class="slot side" class:tg={d.tsumogiri} class:settle on:animationend={() => settle && (settled = -1)}>
            <Tile kind={d.kind} red={d.red} {size} rotate={90} dim={d.calledBy !== undefined} furi={furi.has(r * cols + i)} />
          </div>
        {:else}
          <div class="slot" class:tg={d.tsumogiri} class:settle on:animationend={() => settle && (settled = -1)}>
            <Tile kind={d.kind} red={d.red} {size} dim={d.calledBy !== undefined} furi={furi.has(r * cols + i)} />
          </div>
        {/if}
      {/each}
    </div>
  {/each}
  </div>
  {#if big}
    {#key bigIdx}
      <div class="slot big" class:side={big.riichi} class:tg={big.tsumogiri} style="--tw:{bigSize}px;--th:{Math.round(bigSize * (4 / 3))}px">
        <Tile kind={big.kind} red={big.red} size={bigSize} rotate={big.riichi ? 90 : 0} furi={furi.has(bigIdx)} />
      </div>
    {/key}
  {:else if reserve}
    <div class="bigspace" style="width:{bigSize}px"></div>
  {/if}
</div>

<style>
  .pond {
    display: flex;
    flex-direction: row;
    align-items: flex-start;
    gap: 6px;
    flex: none; /* never squeezed below 6-wide by the parent */
  }
  .grid {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .prow {
    display: flex;
    flex-wrap: nowrap;
    gap: 3px;
    align-items: flex-end;
    min-height: var(--th);
  }
  .slot {
    position: relative;
    flex: none;
    width: var(--tw);
    height: var(--th);
    display: grid;
    place-items: center;
  }
  /* tsumogiri (thrown straight from the draw): a faint veil, as on Tenhou, so
     hand-cuts stand out for reading */
  .slot.tg::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 2px;
    background: rgba(40, 34, 26, 0.22);
    pointer-events: none;
  }
  /* the newest discard on the table, held big beside the grid: it lands with a
     small pop, and shrinks into its slot when the next tile is thrown */
  .slot.big {
    animation: bigin 0.24s cubic-bezier(0.2, 1.4, 0.4, 1) both;
    transform-origin: left center;
  }
  @keyframes bigin {
    from { transform: scale(0.6); opacity: 0; }
  }
  .bigspace { flex: none; }
  /* landing in its slot: a short ease down from a touch bigger, so it reads as
     the same tile arriving, not a second one flashing over its neighbours */
  .slot.settle {
    animation: settle 0.22s cubic-bezier(0.3, 0, 0.2, 1) both;
    z-index: 3;
  }
  @keyframes settle {
    from { transform: scale(1.25); opacity: 0.4; }
  }
  @media (prefers-reduced-motion: reduce) {
    .slot.big,
    .slot.settle { animation: none; }
  }
  /* riichi declaration tile: lying on its side */
  .slot.side {
    width: var(--th);
    height: var(--tw);
  }
</style>
