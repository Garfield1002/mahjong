<script lang="ts">
  /** A yaku, explained: opened from the coach's route or a win card's yaku line. */
  import Tile from './Tile.svelte';
  import { yakuCard } from '../lib/ui';
  import { yakuEnglish } from '../lib/tiles';
  import { YAKU_CARDS } from '../lib/course/yakuCards';
  import { parseHand } from '@mahjong/engine';

  $: name = $yakuCard;
  $: card = name ? YAKU_CARDS[name] : undefined;
  /** the example, set by set; the sets that don't make the yaku are greyed */
  $: sets = (card?.hand ?? '').split(' ').filter(Boolean).map((part, i) => ({ tiles: parseHand(part).tiles, dim: !!card?.key && !card.key.includes(i) }));
  const close = () => yakuCard.set(null);
  function key(e: KeyboardEvent) {
    if (name && e.key === 'Escape') close(), e.preventDefault();
  }
</script>

<svelte:window on:keydown={key} />
{#if name}
  <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
  <div class="scrim" on:click={close}>
    <!-- svelte-ignore a11y-no-noninteractive-element-interactions -->
    <div class="card paper" role="dialog" aria-label={name} on:click|stopPropagation>
      <button class="x" aria-label="close" on:click={close}>×</button>
      <h3>{name}</h3>
      {#if yakuEnglish(name)}<p class="en">{yakuEnglish(name)}</p>{/if}
      {#if card}
        <p class="how">{card.how}</p>
        {#if sets.length}
          <div class="hand">
            {#each sets as set, i (i)}<span class="set" class:dim={set.dim}>{#each set.tiles as k, j (j)}<Tile kind={k} size={22} plain />{/each}</span>{/each}
          </div>
        {/if}
        <p class="han">{card.han}</p>
      {/if}
    </div>
  </div>
{/if}

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 75;
    display: grid;
    place-items: center;
    background: #000a;
  }
  .card {
    position: relative;
    width: min(92vw, 420px);
    border-radius: 14px;
    padding: 16px 18px;
  }
  .x {
    position: absolute;
    top: 6px;
    right: 10px;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 22px;
    cursor: pointer;
  }
  h3 {
    margin: 0;
    font-size: 18px;
  }
  .en {
    margin: 2px 0 0;
    color: var(--muted);
    font-size: 13px;
  }
  .how {
    margin: 10px 0;
    font-size: 14px;
    line-height: 1.4;
  }
  .hand {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 7px;
  }
  .set {
    display: inline-flex;
    gap: 1px;
  }
  /* sets that don't make the yaku: there, but quiet */
  .set.dim {
    opacity: 0.32;
    filter: grayscale(1);
  }
  .han {
    margin: 10px 0 0;
    font-size: 13px;
    font-weight: 800;
    color: var(--gold, #a77b2c);
  }
</style>
