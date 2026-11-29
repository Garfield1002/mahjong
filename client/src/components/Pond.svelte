<script lang="ts">
  import Tile from './Tile.svelte';
  import type { Discard } from '@mahjong/engine';

  export let discards: Discard[] = [];
  export let size = 18;
  export let perRun = 6; // tiles per row (upright) or per column (rotated)
  export let rotate = 0; // 0 = you/toimen (upright); +90 left, -90 right (sideways)

  $: h = Math.round(size * (4 / 3));
  $: vertical = rotate !== 0;
  // a sideways tile swaps its footprint so the grid still packs tightly
  $: slotW = vertical ? h : size;
  $: slotH = vertical ? size : h;
  $: mirror = rotate < 0; // right-hand pond builds its columns toward the centre
  $: extent = perRun * ((vertical ? slotH : slotW) + 3);
</script>

<div class="pond" class:vertical class:mirror style="--extent:{extent}px">
  {#each discards as d}
    <div
      class="slot"
      class:riichi={d.riichi}
      class:called={d.calledBy !== undefined}
      style="width:{slotW}px;height:{slotH}px"
    >
      <Tile kind={d.kind} red={d.red} {size} {rotate} dim={d.calledBy !== undefined} />
    </div>
  {/each}
</div>

<style>
  .pond {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    align-content: flex-start;
  }
  .pond:not(.vertical) {
    width: fit-content;
    max-width: min(var(--extent), 100%);
  }
  .pond.vertical {
    flex-direction: column;
    height: fit-content;
    max-height: var(--extent);
  }
  .pond.vertical.mirror {
    flex-wrap: wrap-reverse;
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
