<script lang="ts">
  import Tile from './Tile.svelte';
  import type { Discard } from '@mahjong/engine';

  export let discards: Discard[] = [];
  export let size = 26;
  export let perRow = 6;
  export let rotate = 0; // 0 for you/toimen (upright), ±90 for the side players

  $: h = Math.round(size * (4 / 3));
  // a sideways tile swaps its footprint so the grid still packs tightly
  $: slotW = rotate ? h : size;
  $: slotH = rotate ? size : h;
</script>

<div class="pond" style="--w:{perRow * (slotW + 3)}px">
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
    width: fit-content;
    max-width: min(var(--w), 100%);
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
