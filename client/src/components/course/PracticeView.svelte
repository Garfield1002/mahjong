<script lang="ts">
  /** The practice game: you against three bots, with the coach and a Hint button. */
  import { onDestroy } from 'svelte';
  import Table from '../Table.svelte';
  import Coach from './Coach.svelte';
  import { Practice } from '../../lib/course/practice';
  import { showTableEvents, paceAfter } from '../../lib/course/feel';
  import { get } from 'svelte/store';
  import { spotKind } from '../../lib/groups';
  import type { Action, PlayerView } from '@mahjong/engine';

  export let onClose: () => void;

  const BOT_MS = 700;
  let game = new Practice();
  let view: PlayerView = game.view();
  let tip = '';
  let tipTone: 'tip' | 'say' = 'tip';
  let timer: ReturnType<typeof setTimeout> | null = null;

  function pump() {
    if (timer) clearTimeout(timer);
    timer = null;
    view = game.view();
    const t = game.tip();
    if (t) {
      tip = t;
      tipTone = 'tip';
    }
    if (game.next() === 'bot') {
      timer = setTimeout(() => {
        showTableEvents(game.botMove());
        pump();
      }, paceAfter(BOT_MS));
    }
  }

  function act(a: Action) {
    spotKind.set(null);
    try {
      showTableEvents(game.act(a));
    } catch {
      return;
    }
    // a tip about the moment just played is done with
    tip = '';
    hinted = null;
    pump();
  }

  /** the hint is up for this discard: tapping another tile asks "why not this one?" */
  let hinted: number | null = null;
  function hint() {
    // the tile you picked out (tap, or the keyboard) is the one to compare
    const chosen = get(spotKind);
    const h = game.hint(chosen);
    if (!h) return;
    hinted = h.kind ?? null;
    tip = h.text;
    tipTone = 'say';
    spotKind.set(h.kind ?? null);
  }
  $: if (hinted != null && tipTone === 'say' && $spotKind != null && view.phase === 'playing') {
    const h = game.hint($spotKind);
    if (h && h.kind === hinted) tip = h.text;
  }

  function next() {
    game.advance();
    tip = '';
    pump();
  }

  function again() {
    game = new Practice();
    tip = '';
    pump();
  }

  pump();
  onDestroy(() => {
    if (timer) clearTimeout(timer);
    spotKind.set(null);
  });

  $: yourMove = view.phase === 'playing' && view.legal.length > 0;
</script>

<Table {view} onAct={act} onNext={next} onNewGame={again} coach simple />
{#if view.phase === 'playing'}
  {#if tip}
    <Coach text={tip} tone={tipTone} onHint={yourMove && tipTone === 'tip' ? hint : null} onClose={() => (tip = '')} />
  {:else if yourMove}
    <button class="hint" on:click={hint}>Hint</button>
  {/if}
{/if}
<button class="leave" on:click={onClose} aria-label="back to the lessons">×</button>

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
  .leave {
    position: fixed;
    z-index: 36;
    top: calc(var(--board-top, 0px) - 2px);
    right: max(6px, calc(100vw - var(--board-left, 0px) - var(--board-w, 100vw) - 2px));
    width: 30px;
    height: 30px;
    border-radius: 50%;
    border: 0;
    background: #17130fcc;
    color: #f2e8d4;
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
  }
</style>
