<script lang="ts">
  import Tile from './Tile.svelte';
  import type { Discard } from '@mahjong/engine';

  export let discards: Discard[] = [];
  export let size = 24;
  // which way this player's tiles face: up = you, down = toimen, left/right = sides
  export let orient: 'up' | 'down' | 'left' | 'right' = 'up';
  export let cols = 6; // tiles per row (or per column for the side seats)

  const ROT = { up: 0, down: 180, left: 90, right: -90 } as const;
  $: rot = ROT[orient];
  $: vertical = orient === 'left' || orient === 'right';
  $: tw = size;
  $: th = Math.round(size * (4 / 3));
  // a rotated (side) tile occupies a landscape slot; up/down stay portrait
  $: sw = vertical ? th : tw;
  $: sh = vertical ? tw : th;
  // cap the run: 6 across for up/down, 6 down for the sides
  $: run = `calc(${cols} * ${vertical ? sh : sw}px + ${cols - 1} * 3px)`;
</script>

<!-- Every pond reads the same for its own player (first discard at the corner,
     filling along then wrapping). Tiles are rotated individually to face the
     seat; the sides stack into columns instead of rows. -->
<div
  class="pond"
  class:vertical
  style="--sw:{sw}px;--sh:{sh}px;--run:{run}"
>
  {#each discards as d}
    <div class="slot" class:riichi={d.riichi}>
      <Tile kind={d.kind} red={d.red} {size} rotate={rot} dim={d.calledBy !== undefined} />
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
  }
  .pond:not(.vertical) {
    flex-direction: row;
    max-width: var(--run);
  }
  .pond.vertical {
    flex-direction: column;
    max-height: var(--run);
  }
  .slot {
    position: relative;
    flex: none;
    width: var(--sw);
    height: var(--sh);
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
