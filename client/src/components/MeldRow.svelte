<script lang="ts">
  import Tile from './Tile.svelte';
  import type { CalledMeld } from '@mahjong/engine';

  export let melds: CalledMeld[] = [];
  export let size = 18;
</script>

{#if melds.length}
  <div class="melds">
    {#each melds as m, mi (mi)}
      <div class="meld">
        {#each m.tiles as k, i (i)}
          <Tile kind={k} size={size} back={m.type === 'ankan' && (i === 0 || i === 3)} />
        {/each}
      </div>
    {/each}
  </div>
{/if}

<style>
  .melds {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    justify-content: center;
    padding-bottom: 3px;
    border-bottom: 1px dashed #ffffff26;
    margin-bottom: 2px;
  }
  .meld {
    display: flex;
    gap: 1px;
    padding: 2px;
    border-radius: 6px;
    background: #ffffff16;
  }
</style>
