<script lang="ts">
  import Tile from './Tile.svelte';
  import type { Discard } from '@mahjong/engine';

  export let discards: Discard[] = [];
  export let size = 18;
  export let perRun = 6; // tiles per row before wrapping

  $: h = Math.round(size * (4 / 3));
</script>

<!-- always an upright left-to-right, top-to-bottom grid (newest tile last);
     side players are rotated as a whole block by the parent -->
<div class="pond" style="--w:{perRun * (size + 3)}px">
  {#each discards as d}
    <div
      class="slot"
      class:riichi={d.riichi}
      class:called={d.calledBy !== undefined}
      style="width:{size}px;height:{h}px"
    >
      <Tile kind={d.kind} red={d.red} {size} dim={d.calledBy !== undefined} />
    </div>
  {/each}
</div>

<style>
  .pond {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    width: fit-content;
    max-width: var(--w);
    align-content: flex-start;
  }
  .slot {
    position: relative;
    display: grid;
    place-items: center;
    min-width: 0;
  }
  .slot.riichi {
    box-shadow: 0 0 0 2px var(--warn);
    border-radius: 7px;
  }
  .slot.riichi::after {
    content: '';
    position: absolute;
    top: -3px;
    right: -3px;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #e53935;
    box-shadow: 0 0 0 1.5px var(--felt);
  }
</style>
