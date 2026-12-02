<script lang="ts">
  /**
   * A learning table's coach (the host turned it on in the lobby): the
   * practice game's Hint at a real table — what the bot would do in your
   * place and why; tap another tile while it shows to ask "why not this one?".
   * H asks too.
   */
  import { get } from 'svelte/store';
  import Coach from './course/Coach.svelte';
  import { hintFor } from '../lib/course/explain';
  import { spotKind } from '../lib/groups';
  import type { PlayerView } from '@mahjong/engine';

  export let view: PlayerView;

  let tip = '';
  let hinted: number | null = null;
  /** which decision the tip is about: a new one clears it */
  let tipFor = '';
  $: decision = `${view.turn}|${view.sub}|${view.wallRemaining}|${view.legal.length}|${view.claim?.tile.id ?? ''}`;
  $: if (tip && decision !== tipFor) (tip = ''), (hinted = null);
  $: yourMove = view.phase === 'playing' && view.legal.length > 0;

  function hint() {
    const h = hintFor(view, get(spotKind));
    if (!h) return;
    tip = h.text;
    tipFor = decision;
    hinted = h.kind ?? null;
    spotKind.set(h.kind ?? null);
  }
  // the hint is up for a discard: another tile picked out asks "why not this one?"
  $: if (hinted != null && tip && $spotKind != null) {
    const h = hintFor(view, $spotKind);
    if (h && h.kind === hinted) tip = h.text;
  }

  function key(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.closest?.('input, textarea') || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (e.key.toLowerCase() === 'h' && yourMove) hint(), e.preventDefault();
  }
</script>

<svelte:window on:keydown={key} />
{#if tip}
  <Coach text={tip} tone="say" onClose={() => ((tip = ''), (hinted = null))} />
{:else if yourMove}
  <button class="hint" on:click={hint}>Hint</button>
{/if}

<style>
  .hint {
    position: fixed;
    z-index: 35;
    top: calc(var(--board-top, 0px) + 8px);
    left: calc(var(--board-left, 0px) + 8px);
    border: 0;
    border-radius: 6px;
    padding: 7px 12px;
    background: #f2e8d4;
    color: #2f6b5a;
    box-shadow: inset 0 0 0 1.5px #2f6b5a, 0 6px 16px #0008;
    font: inherit;
    font-size: 13px;
    font-weight: 800;
    cursor: pointer;
  }
</style>
