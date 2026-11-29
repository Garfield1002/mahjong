<script lang="ts">
  import Tile from './Tile.svelte';
  import type { Discard } from '@mahjong/engine';

  export let discards: Discard[] = [];
  export let size = 24;
  export let cols = 6; // tiles per row
  export let rows = 3; // rows reserved, so every pond is the same fixed rectangle

  $: h = Math.round(size * (4 / 3));
</script>

<!-- a fixed cols×rows rectangle (same for every player); tiles fill left→right,
     top→bottom, newest last. Side players are rotated as a whole block by parent -->
<div class="pond" style="--tw:{size}px;--th:{h}px;--cols:{cols};--rows:{rows}">
  {#each discards as d}
    <div class="slot" class:riichi={d.riichi} class:called={d.calledBy !== undefined}>
      <Tile kind={d.kind} red={d.red} {size} dim={d.calledBy !== undefined} />
    </div>
  {/each}
</div>

<style>
  .pond {
    display: grid;
    grid-template-columns: repeat(var(--cols), var(--tw));
    grid-auto-rows: var(--th);
    gap: 3px;
    justify-content: start;
    align-content: start;
    /* fixed-width rectangle (always 6 wide) that grows row by row from the hub
       side outward — stays anchored whether it holds 2 tiles or 18 */
    width: calc(var(--cols) * var(--tw) + (var(--cols) - 1) * 3px);
  }
  .slot {
    position: relative;
    width: var(--tw);
    height: var(--th);
    display: grid;
    place-items: center;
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
