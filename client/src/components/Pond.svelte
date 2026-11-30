<script lang="ts">
  import Tile from './Tile.svelte';
  import type { Discard } from '@mahjong/engine';

  export let discards: Discard[] = [];
  export let size = 24;
  export let cols = 6; // tiles per row before wrapping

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
  {#each rows as row}
    <div class="prow">
      {#each row as d}
        {#if d.riichi}
          <div class="slot side">
            <Tile kind={d.kind} red={d.red} {size} rotate={90} dim={d.calledBy !== undefined} />
          </div>
        {:else}
          <div class="slot">
            <Tile kind={d.kind} red={d.red} {size} dim={d.calledBy !== undefined} />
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
  /* riichi declaration tile: lying on its side */
  .slot.side {
    width: var(--th);
    height: var(--tw);
  }
</style>
