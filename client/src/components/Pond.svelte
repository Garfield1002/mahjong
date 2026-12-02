<script lang="ts">
  import Tile from './Tile.svelte';
  import type { Discard } from '@mahjong/engine';

  export let discards: Discard[] = [];
  export let size = 24;
  export let cols = 6; // tiles per row before wrapping
  /** this seat made the latest discard on the table: mark its last tile */
  export let latest = false;
  /** indices of discards that keep you furiten (a red sheen) */
  export let furi: Set<number> = new Set();

  $: tw = size;
  $: th = Math.round(size * (4 / 3));
  // explicit rows of `cols`: the riichi tile lies sideways and makes its row a
  // little wider, as on a real table, instead of bumping a tile to the next row
  $: rows = Array.from({ length: Math.ceil(discards.length / cols) }, (_, i) =>
    discards.slice(i * cols, (i + 1) * cols),
  );
</script>

<!-- The whole play area is rotated as a unit by the parent, so tiles don't
     rotate individually here (except the sideways riichi tile). -->
<div class="pond" style="--tw:{tw}px;--th:{th}px">
  {#each rows as row, r}
    <div class="prow">
      {#each row as d, i}
        {@const last = latest && r * cols + i === discards.length - 1 && d.calledBy === undefined}
        {#if d.riichi}
          <div class="slot side" class:tg={d.tsumogiri} class:last>
            <Tile kind={d.kind} red={d.red} {size} rotate={90} dim={d.calledBy !== undefined} furi={furi.has(r * cols + i)} />
          </div>
        {:else}
          <div class="slot" class:tg={d.tsumogiri} class:last>
            <Tile kind={d.kind} red={d.red} {size} dim={d.calledBy !== undefined} furi={furi.has(r * cols + i)} />
          </div>
        {/if}
      {/each}
    </div>
  {/each}
</div>

<style>
  .pond {
    display: flex;
    flex-direction: column;
    gap: 3px;
    flex: none; /* never squeezed below 6-wide by the parent */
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
  /* the newest discard on the table: a vermilion frame round it, thick enough
     to survive a stream's compression, landing with a small pop */
  .slot.last::before {
    content: '';
    position: absolute;
    inset: calc(var(--tw) * -0.1);
    border: max(2px, calc(var(--tw) * 0.11)) solid var(--accent);
    border-radius: calc(var(--tw) * 0.18);
    pointer-events: none;
    z-index: 4;
    animation: lastin 0.32s cubic-bezier(0.2, 1.5, 0.4, 1) both;
  }
  @keyframes lastin {
    from { transform: scale(1.5); opacity: 0; }
  }
  @media (prefers-reduced-motion: reduce) {
    .slot.last::before { animation: none; }
  }
  /* riichi declaration tile: lying on its side */
  .slot.side {
    width: var(--th);
    height: var(--tw);
  }
</style>
