<script lang="ts">
  /** The practice game: you against three bots, with the coach's panel (strategy, tactics). */
  import { onDestroy } from 'svelte';
  import Table from '../Table.svelte';
  import CoachPanel from '../CoachPanel.svelte';
  import { Practice } from '../../lib/course/practice';
  import { showTableEvents, paceAfter } from '../../lib/course/feel';
  import { spotKind } from '../../lib/groups';
  import type { Action, PlayerView } from '@mahjong/engine';

  export let onClose: () => void;

  const BOT_MS = 700;
  let game = new Practice();
  let view: PlayerView = game.view();
  let tip = '';
  let panel: CoachPanel;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function pump() {
    if (timer) clearTimeout(timer);
    timer = null;
    view = game.view();
    const t = game.tip();
    if (t) tip = t;
    if (game.next() === 'bot') {
      timer = setTimeout(() => {
        showTableEvents(game.botMove());
        pump();
      }, paceAfter(BOT_MS));
    }
  }

  function act(a: Action) {
    panel?.judgeAct(a);
    spotKind.set(null);
    try {
      showTableEvents(game.act(a));
    } catch {
      return;
    }
    // a tip about the moment just played is done with
    tip = '';
    pump();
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
</script>

<Table {view} onAct={act} onNext={next} onNewGame={again} coach simple />
<CoachPanel bind:this={panel} {view} note={tip} onNote={() => (tip = '')} />
<button class="leave" on:click={onClose} aria-label="back to the lessons">×</button>

<style>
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
