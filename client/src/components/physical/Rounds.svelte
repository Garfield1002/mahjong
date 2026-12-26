<script lang="ts">
  /** Every round so far: what happened and what it changed. Tap one to correct it. */
  import { createEventDispatcher } from 'svelte';
  import type { Game, play, Step } from '../../lib/physical';
  import { windKanji, windName } from '../../lib/tiles';

  export let game: Game;
  export let state: ReturnType<typeof play>;
  export let undo: boolean;
  const dispatch = createEventDispatcher<{ open: number; adjust: void; undo: void; setup: void; end: void; close: void }>();

  const list = (l: number[]) => [...l].sort().map((s) => game.names[s]).join(', ');
  function told({ round: r, wins }: Step): string {
    if (r.type === 'win') {
      const each = wins.map((w) => `${game.names[w.seat]} ${w.limit || `${w.han} han ${w.fu} fu`}`).join(', ');
      return `${each} · ${r.from === null ? 'tsumo' : `ron from ${game.names[r.from]}`}`;
    }
    if (r.type === 'draw') return r.nagashi.length ? `Nagashi mangan · ${list(r.nagashi)}` : `Draw · ${r.tenpai.length === 0 ? 'all noten' : r.tenpai.length === 4 ? 'all tenpai' : `tenpai ${list(r.tenpai)}`}`;
    if (r.type === 'abort') return 'Abortive draw';
    return r.type === 'chombo' ? `Chombo · ${game.names[r.seat]}` : 'Points adjusted';
  }
  const signed = (n: number) => (n ? (n > 0 ? '+' : '−') + Math.abs(n).toLocaleString() : '·');
</script>

<div class="page">
  <header>
    <h1 class="serif">Rounds</h1>
    {#if undo}<button class="btn small" on:click={() => dispatch('undo')}>Undo</button>{/if}
    <button class="btn small" on:click={() => dispatch('close')}>Table</button>
  </header>
  <section class="paper">
    <div class="line names">
      <span></span>
      {#each game.names as n}<b>{n}</b>{/each}
    </div>
    {#each state.steps as step, i}
      <button class="round" on:click={() => dispatch('open', i)}>
        <span class="line">
          <span class="r" aria-label="{windName(step.before.wind)} {step.before.kyoku}, {step.before.honba} honba"><i>{windKanji(step.before.wind)}</i>{step.before.kyoku}{#if step.before.honba}<small>+{step.before.honba}</small>{/if}</span>
          {#each step.deltas as d}<span class="d" class:up={d > 0} class:down={d < 0}>{signed(d)}</span>{/each}
        </span>
        <span class="told">{told(step)}{#if step.wins.some((w) => w.noYaku)}<b>{' · No yaku'}</b>{/if}</span>
      </button>
    {/each}
    <div class="line sum">
      <span></span>
      {#each state.now.scores as v}<b>{v.toLocaleString()}</b>{/each}
    </div>
  </section>
  <div class="acts">
    <button class="btn" on:click={() => dispatch('adjust')}>Adjust points</button>
    <button class="btn" on:click={() => dispatch('setup')}>Names and rules</button>
    <button class="btn" on:click={() => dispatch('end')}>End the game</button>
    <a class="btn" href="./">Close</a>
  </div>
</div>

<style>
  .page {
    height: 100%;
    max-width: 600px;
    margin: 0 auto;
    padding: max(12px, env(safe-area-inset-top)) 12px max(20px, env(safe-area-inset-bottom));
    overflow-y: auto;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 10px;
  }
  h1 {
    flex: 1;
    margin: 0;
    font-size: 24px;
    font-weight: 800;
  }
  .btn.small {
    padding: 0 14px;
    min-height: 44px;
    font-size: 14px;
    box-shadow: none;
  }
  section {
    padding: 4px 10px;
    border-radius: 12px;
    box-shadow: none;
  }
  .line {
    display: grid;
    grid-template-columns: 46px repeat(4, minmax(0, 1fr));
    align-items: baseline;
    gap: 4px;
    text-align: right;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
  .names {
    padding: 8px 0;
  }
  .names b {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--serif);
  }
  .round {
    display: block;
    width: 100%;
    min-height: 54px;
    padding: 7px 0;
    border: 0;
    border-top: 1px solid var(--line);
    background: none;
    color: var(--text);
    text-align: left;
  }
  .r {
    text-align: left;
    font-weight: 700;
    white-space: nowrap;
  }
  .r i {
    margin-right: 2px;
    font-family: var(--brush);
    font-style: normal;
    font-weight: 400;
    font-size: 17px;
  }
  .r small {
    margin-left: 2px;
    color: var(--muted);
  }
  .d {
    color: var(--muted);
  }
  .d.up {
    color: var(--good);
  }
  .d.down {
    color: var(--bad);
  }
  .told {
    display: block;
    margin-top: 2px;
    color: var(--muted);
    font-size: 13px;
  }
  .told b {
    color: var(--bad);
  }
  .sum {
    padding: 11px 0;
    border-top: 1px solid var(--text);
  }
  .acts {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-top: 12px;
  }
  .acts .btn {
    padding: 12px 6px;
    font-size: 14px;
    text-align: center;
    text-decoration: none;
    box-shadow: none;
  }
</style>
