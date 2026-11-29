<script lang="ts">
  import { fly, fade } from 'svelte/transition';
  import { flip } from 'svelte/animate';
  import Tile from './Tile.svelte';
  import { toasts } from '../lib/net';
</script>

<div class="feed">
  {#each $toasts as t (t.id)}
    <div
      class="toast {t.tone}"
      in:fly={{ y: -8, duration: 160 }}
      out:fade={{ duration: 220 }}
      animate:flip={{ duration: 160 }}
    >
      <span class="label">{t.text}</span>
      {#if t.tile != null}<Tile kind={t.tile} size={20} />{/if}
    </div>
  {/each}
</div>

<style>
  .feed {
    position: fixed;
    /* clear the top player's nameplate so a callout never covers a name */
    top: calc(92px + env(safe-area-inset-top));
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    z-index: 40;
    pointer-events: none;
  }
  .toast {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 6px 10px 6px 12px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 700;
    color: var(--text);
    background: color-mix(in srgb, var(--panel) 92%, transparent);
    border: 1px solid var(--line);
    box-shadow: 0 6px 20px #0006;
    backdrop-filter: blur(6px);
    white-space: nowrap;
  }
  /* each tone borrows its accent so a call/riichi/dora reads at a glance */
  .toast.riichi {
    border-color: #e5484d;
    box-shadow: 0 0 0 1px #e5484d55, 0 6px 20px #0006;
  }
  .toast.call {
    border-color: var(--warn);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--warn) 45%, transparent), 0 6px 20px #0006;
  }
  .toast.dora {
    border-color: var(--accent);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 45%, transparent), 0 6px 20px #0006;
  }
  .label {
    letter-spacing: 0.2px;
  }
</style>
