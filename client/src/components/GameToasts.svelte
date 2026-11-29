<script lang="ts">
  import { scale, fade } from 'svelte/transition';
  import { flip } from 'svelte/animate';
  import { backOut } from 'svelte/easing';
  import Tile from './Tile.svelte';
  import { toasts } from '../lib/net';
</script>

<div class="feed">
  {#each $toasts as t (t.id)}
    {@const parts = t.text.split(' · ')}
    <div
      class="toast {t.tone}"
      in:scale={{ duration: 220, start: 0.8, easing: backOut }}
      out:fade={{ duration: 240 }}
      animate:flip={{ duration: 180 }}
    >
      {#if parts.length > 1}<span class="who">{parts[0]}</span>{/if}
      <span class="act">{parts[parts.length - 1]}</span>
      {#if t.tile != null}<span class="tl"><Tile kind={t.tile} size={26} /></span>{/if}
    </div>
  {/each}
</div>

<style>
  .feed {
    position: fixed;
    /* over the lower empty felt, clear of the central scoreboard/wall count */
    top: 62%;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    z-index: 45;
    pointer-events: none;
  }
  .toast {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 9px 15px;
    border-radius: 14px;
    color: #fff;
    background: linear-gradient(180deg, #202c27f2, #141d19f2);
    box-shadow: 0 10px 30px #0008, inset 0 1px 0 #ffffff1c;
    backdrop-filter: blur(8px);
    white-space: nowrap;
    border: 1px solid #ffffff1f;
  }
  .toast .who {
    font-weight: 700;
    font-size: 14px;
    opacity: 0.9;
  }
  .toast .act {
    font-weight: 800;
    font-size: 15px;
    letter-spacing: 1.2px;
    text-transform: uppercase;
  }
  /* the action word takes the tone colour */
  .toast.call .act {
    color: var(--gold);
  }
  .toast.riichi {
    border-color: #e5484d66;
    box-shadow: 0 10px 30px #0008, 0 0 0 1px #e5484d55, inset 0 1px 0 #ffffff1c;
  }
  .toast.riichi .act {
    color: #ff7a7e;
  }
  .toast.dora .act {
    color: var(--accent);
  }
  .tl {
    line-height: 0;
    filter: drop-shadow(0 2px 4px #0006);
  }
</style>
