<script lang="ts">
  import Tile from './Tile.svelte';
  import { toasts } from '../lib/net';
</script>

<!-- Call banners: a washi slip stamped by the caller's seat — a brushed kanji,
     the caller's name, the tile they took. Animated with plain CSS keyframes
     (transform + opacity only) so mobile Safari always paints them. -->
{#each $toasts as t (t.id)}
  <div class="slip {t.side} {t.tone}" aria-live="polite" aria-label="{t.name} {t.word}">
    {#if t.kana}<span class="kana">{t.kana}</span>{/if}
    <span class="who">
      {#if t.name}<span class="nm">{t.name}</span>{/if}
      {#if !t.kana}<span class="wd">{t.word}</span>{/if}
    </span>
    {#if t.tile != null}<span class="tl"><Tile kind={t.tile} size={28} /></span>{/if}
  </div>
{/each}

<style>
  .slip {
    position: fixed;
    z-index: 45;
    pointer-events: none;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 12px 6px 10px;
    white-space: nowrap;
    max-width: calc(100vw - 20px);
    border-radius: 6px;
    background: #f2e8d4;
    color: #17130f;
    border-left: 6px solid var(--shu);
    box-shadow: 0 10px 26px #000000a6;
    /* stamped down: lands big and crooked, settles */
    animation:
      land 0.42s cubic-bezier(0.25, 1.5, 0.45, 1) both,
      leave 0.3s 2s ease-in forwards;
  }
  /* each side enters from its own edge of the table */
  /* positions follow the board (Table publishes its top and height): the top
     banner over the top pond, the side ones below the centre plate */
  .slip.top {
    top: calc(var(--board-top, 0px) + var(--board-h, 600px) * 0.08);
    left: 50%;
    --from: translate(-50%, -40px);
    --at: translate(-50%, 0) rotate(-2deg);
  }
  .slip.left {
    top: calc(var(--board-top, 0px) + var(--board-h, 600px) * 0.7);
    /* by the seat's edge of the mat (centred on desktop), not the window's */
    left: calc(var(--board-left, 0px) + 10px);
    --from: translate(-60px, 0);
    --at: translate(0, 0) rotate(-3deg);
  }
  .slip.right {
    top: calc(var(--board-top, 0px) + var(--board-h, 600px) * 0.8);
    right: calc(100vw - var(--board-left, 0px) - var(--board-w, 100vw) + 10px);
    --from: translate(60px, 0);
    --at: translate(0, 0) rotate(3deg);
  }
  .slip.you {
    bottom: calc(var(--tray-h, 250px) + 12px);
    left: 50%;
    --from: translate(-50%, 40px);
    --at: translate(-50%, 0) rotate(-2deg);
  }
  .slip.center {
    top: 30%;
    left: 50%;
    --from: translate(-50%, -20px);
    --at: translate(-50%, 0);
    border-left-color: var(--gold);
  }
  @keyframes land {
    0% { opacity: 0; transform: var(--from) scale(1.35); }
    60% { opacity: 1; transform: var(--at) scale(0.96); }
    100% { opacity: 1; transform: var(--at) scale(1); }
  }
  @keyframes leave {
    to { opacity: 0; transform: var(--at) scale(0.9); }
  }
  .kana {
    font-family: var(--brush);
    font-size: 34px;
    line-height: 1;
  }
  .who {
    display: flex;
    flex-direction: column;
    line-height: 1.1;
  }
  .nm {
    font-family: var(--serif);
    font-weight: 800;
    font-size: 15px;
    max-width: 28vw;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .wd {
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 2.5px;
    text-transform: uppercase;
    color: var(--shu);
  }
  .dora .wd {
    font-family: var(--serif);
    font-size: 15px;
    letter-spacing: 0.5px;
    text-transform: none;
    color: #7a5a1c;
  }
  .tl {
    line-height: 0;
  }
  @media (prefers-reduced-motion: reduce) {
    .slip {
      animation: leave 0.3s 2s ease-in forwards;
      transform: var(--at);
    }
  }
</style>
