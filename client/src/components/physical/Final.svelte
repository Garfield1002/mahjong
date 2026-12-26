<script lang="ts">
  /** The final places. */
  import { createEventDispatcher } from 'svelte';
  import Landscape from '../Landscape.svelte';
  import Seal from '../Seal.svelte';
  import { standings, type Game, type Pos } from '../../lib/physical';

  export let game: Game;
  export let now: Pos;
  const dispatch = createEventDispatcher<{ rounds: void; on: void; new: void }>();
  const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(1);
</script>

<Landscape />
<div class="gate">
  <div class="card paper">
    <Seal text="終局" size={58} />
    <ol>
      {#each standings(game, now) as p, i}
        <li class:first={i === 0}>
          <span class="i serif">{i + 1}</span>
          <b class="serif">{game.names[p.seat]}</b>
          <span class="s">{p.score.toLocaleString()}</span>
          <strong class="serif">{signed(p.final)}</strong>
        </li>
      {/each}
    </ol>
    <button class="btn primary" on:click={() => dispatch('new')}>New game</button>
    <div class="two">
      <button class="btn" on:click={() => dispatch('rounds')}>Rounds</button>
      <button class="btn" on:click={() => dispatch('on')}>Play on</button>
    </div>
  </div>
</div>

<style>
  .gate {
    position: relative;
    z-index: 1;
    height: 100%;
    overflow-y: auto;
    display: flex;
    padding: 16px;
  }
  .card {
    width: 100%;
    max-width: 400px;
    margin: auto;
    padding: 22px 18px;
    border-radius: 18px;
    text-align: center;
  }
  ol {
    list-style: none;
    margin: 14px 0 18px;
    padding: 0;
  }
  li {
    display: grid;
    grid-template-columns: 22px minmax(0, 1fr) auto 72px;
    align-items: baseline;
    gap: 8px;
    padding: 11px 0;
    border-bottom: 1px solid var(--line);
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  li b {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
    font-size: 17px;
  }
  .i,
  .s {
    color: var(--muted);
  }
  .s {
    font-size: 14px;
  }
  strong {
    font-size: 19px;
  }
  .first strong {
    color: var(--gold);
  }
  .btn {
    width: 100%;
    padding: 13px;
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-top: 8px;
  }
</style>
