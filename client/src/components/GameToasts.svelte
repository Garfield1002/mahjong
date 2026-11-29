<script lang="ts">
  import { fly, fade } from 'svelte/transition';
  import { flip } from 'svelte/animate';
  import { backOut } from 'svelte/easing';
  import Tile from './Tile.svelte';
  import { toasts } from '../lib/net';
</script>

<div class="feed">
  {#each $toasts as t (t.id)}
    {@const parts = t.text.split(' · ')}
    <div
      class="splash {t.tone}"
      in:fly={{ x: -56, duration: 300, easing: backOut }}
      out:fade={{ duration: 260 }}
      animate:flip={{ duration: 200 }}
    >
      <div class="slab">
        <div class="txt">
          {#if parts.length > 1}<span class="who">{parts[0]}</span>{/if}
          <span class="act">{parts[parts.length - 1]}</span>
        </div>
        {#if t.tile != null}<span class="tl"><Tile kind={t.tile} size={34} /></span>{/if}
      </div>
    </div>
  {/each}
</div>

<style>
  .feed {
    position: fixed;
    top: 56%;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    z-index: 45;
    pointer-events: none;
  }
  /* a dramatic angled call banner, not a little pill */
  .splash {
    transform: skewX(-7deg);
    filter: drop-shadow(0 12px 26px #000a);
  }
  .slab {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 22px;
    border-radius: 6px;
    background: linear-gradient(180deg, #1c2722f5, #0e1613f7);
    border-left: 4px solid var(--edge, var(--gold));
    box-shadow: inset 0 1px 0 #ffffff1f, inset -1px 0 0 #ffffff0d;
  }
  .txt {
    transform: skewX(7deg);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    line-height: 1;
  }
  .who {
    font-size: 12px;
    font-weight: 700;
    color: #c6d3cc;
    letter-spacing: 0.4px;
    margin-bottom: 3px;
  }
  .act {
    font-size: 34px;
    font-weight: 900;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    color: #fff;
    text-shadow: 0 2px 10px #0007;
  }
  .tl {
    transform: skewX(7deg);
    line-height: 0;
    filter: drop-shadow(0 3px 6px #0007);
  }

  /* tone colours drive the accent bar + the big word */
  .splash.call {
    --edge: var(--gold);
  }
  .splash.call .act {
    color: #ffd877;
    text-shadow: 0 0 18px #f4cf7466, 0 2px 10px #0008;
  }
  .splash.riichi {
    --edge: #e5484d;
  }
  .splash.riichi .act {
    color: #ff8a8e;
    text-shadow: 0 0 18px #e5484d66, 0 2px 10px #0008;
  }
  .splash.dora {
    --edge: var(--accent);
  }
  .splash.dora .act {
    color: #74e0b0;
    text-shadow: 0 0 18px #3f9e7866, 0 2px 10px #0008;
  }
</style>
