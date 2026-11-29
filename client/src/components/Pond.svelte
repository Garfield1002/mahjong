<script lang="ts">
  import Tile from './Tile.svelte';
  import type { Discard } from '@mahjong/engine';

  export let discards: Discard[] = [];
  export let size = 26;
  export let perRow = 6;
</script>

<div class="pond" style="--w:{perRow * (size + 3)}px">
  {#each discards as d}
    <div class="slot" class:riichi={d.riichi} class:called={d.calledBy !== undefined}>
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
    max-width: min(var(--w), 100%);
    align-content: flex-start;
  }
  .slot {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
    border-radius: 6px;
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
