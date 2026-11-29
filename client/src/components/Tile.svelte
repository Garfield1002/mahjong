<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { face } from '../lib/tiles';

  export let kind = 0;
  export let red = false;
  export let back = false;
  export let size = 44; // width in px
  export let dim = false;
  export let selected = false;
  export let rotate = 0; // degrees
  export let clickable = false;

  const dispatch = createEventDispatcher();
  $: f = face(kind);
  $: h = size * 1.4;
  // keep the suit colour even for red fives; the aka dot/ring signals it instead
  $: mainColor = f.color;
</script>

<button
  class="tile"
  class:dim
  class:selected
  class:clickable
  style="width:{size}px;height:{h}px;transform:rotate({rotate}deg) translateY({selected ? -10 : 0}px);"
  disabled={!clickable}
  on:click={() => dispatch('click')}
  aria-label={back ? 'hidden tile' : f.main + f.sub}
>
  <svg viewBox="0 0 100 140" width="100%" height="100%" aria-hidden="true">
    <rect x="3" y="6" width="94" height="130" rx="14" fill="#00000022" />
    {#if back}
      <rect x="2" y="2" width="96" height="128" rx="14" fill="var(--back)" stroke="var(--back-2)" stroke-width="3" />
      <rect x="16" y="16" width="68" height="100" rx="9" fill="none" stroke="#ffffff33" stroke-width="3" />
      <circle cx="50" cy="66" r="12" fill="#ffffff2e" />
    {:else}
      <rect x="2" y="2" width="96" height="128" rx="14" fill="var(--tile)" stroke={red ? '#e53935' : 'var(--tile-edge)'} stroke-width={red ? 4 : 2.5} />
      {#if kind >= 27}
        <text x="50" y="82" text-anchor="middle" font-size="74" font-weight="700" fill={mainColor}
          font-family="'Hiragino Kaku Gothic ProN','Yu Gothic',Meiryo,serif">{f.main}</text>
      {:else}
        <text x="50" y="66" text-anchor="middle" font-size="62" font-weight="800" fill={mainColor}
          font-family="ui-sans-serif,system-ui,sans-serif">{f.main}</text>
        <text x="50" y="112" text-anchor="middle" font-size="34" font-weight="600" fill={mainColor}
          font-family="'Hiragino Kaku Gothic ProN','Yu Gothic',Meiryo,serif">{f.sub}</text>
      {/if}
      {#if red}
        <circle cx="84" cy="18" r="8" fill="#e53935" />
      {/if}
    {/if}
  </svg>
</button>

<style>
  .tile {
    padding: 0;
    border: 0;
    background: none;
    display: inline-block;
    line-height: 0;
    filter: drop-shadow(0 2px 3px var(--tile-shadow));
    transition: transform 0.08s ease, filter 0.1s ease;
  }
  .tile.dim {
    opacity: 0.5;
  }
  .tile.selected {
    filter: drop-shadow(0 6px 8px rgba(0, 0, 0, 0.4));
  }
  .tile.clickable {
    cursor: pointer;
  }
  .tile.clickable:hover {
    transform: translateY(-4px);
  }
  .tile:disabled {
    cursor: default;
  }
</style>
