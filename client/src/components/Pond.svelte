<script lang="ts">
  import Tile from './Tile.svelte';
  import type { Discard } from '@mahjong/engine';

  export let discards: Discard[] = [];
  export let size = 24;
  export let cols = 6; // tiles per row before wrapping

  $: tw = size;
  $: th = Math.round(size * (4 / 3));
</script>

<!-- A plain horizontal block of discards (rows of `cols`). The whole play area is
     rotated as a unit by the parent, so tiles don't rotate individually here. -->
<div class="pond" style="--tw:{tw}px;--th:{th}px;--max:calc({cols} * {tw}px + {cols - 1} * 3px)">
  {#each discards as d}
    <div class="slot" class:riichi={d.riichi}>
      <Tile kind={d.kind} red={d.red} {size} dim={d.calledBy !== undefined} />
    </div>
  {/each}
</div>

<style>
  .pond {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    align-content: flex-start;
    justify-content: flex-start;
    flex: none; /* don't let the parent squeeze it below 6-wide */
    max-width: var(--max);
  }
  .slot {
    position: relative;
    flex: none;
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
