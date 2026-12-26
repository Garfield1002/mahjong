<script lang="ts">
  /** Every tile, to pick one: a row per suit, the red five at its end. */
  import { createEventDispatcher } from 'svelte';
  import Tile from '../Tile.svelte';

  const dispatch = createEventDispatcher<{ pick: { kind: number; red: boolean } }>();
  const ROWS = [0, 9, 18].map((b) => [...Array.from({ length: 9 }, (_, i) => ({ kind: b + i, red: false })), { kind: b + 4, red: true }]);
  ROWS.push(Array.from({ length: 7 }, (_, i) => ({ kind: 27 + i, red: false })));
  let width = 340;
  $: size = Math.min(38, Math.floor((width - 9 * 4) / 10));
</script>

<div class="keys" bind:clientWidth={width}>
  {#each ROWS as row}
    <div class="line">
      {#each row as t}<Tile kind={t.kind} red={t.red} {size} plain clickable on:click={() => dispatch('pick', t)} />{/each}
    </div>
  {/each}
</div>

<style>
  .keys {
    display: grid;
    gap: 6px;
  }
  .line {
    display: flex;
    gap: 4px;
  }
</style>
