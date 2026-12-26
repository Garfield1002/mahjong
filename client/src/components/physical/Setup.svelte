<script lang="ts">
  /** Who sits where, and the rules. Also opened mid-game, to correct either. */
  import { createEventDispatcher } from 'svelte';
  import Landscape from '../Landscape.svelte';
  import { DEFAULTS, newGame, type Game, type Rules } from '../../lib/physical';
  import { windKanji, windName } from '../../lib/tiles';
  import { keyOf, knownNames, played } from '../../lib/players';
  import { soundOn, toggleSound } from '../../lib/sound';

  export let game: Game | null;
  /** a new game, or the one being played */
  export let fresh: boolean;
  export let back: boolean;
  const dispatch = createEventDispatcher<{ start: Game; back: void }>();

  let names = game ? [...game.names] : ['', '', '', ''];
  let rules: Rules = { ...(game?.rules ?? DEFAULTS) };
  const UMA: [number, number][] = [[20, 10], [30, 10], [10, 5], [0, 0]];
  const STARTS = [25000, 30000];

  // people who played before: a tap seats them
  $: seated = names.map(keyOf);
  $: known = knownNames($played).filter((n) => !seated.includes(keyOf(n))).slice(0, 8);
  $: free = names.findIndex((n) => !n.trim());
  const seat = (n: string) => (names = names.map((x, i) => (i === free ? n : x)));

  function start() {
    const named = names.map((n, i) => n.trim() || windName(27 + i));
    dispatch('start', fresh || !game ? newGame(named, rules) : { ...game, names: named, rules });
  }
  /** a new game often seats the same four elsewhere */
  function swap(i: number) {
    const n = [...names];
    [n[i - 1], n[i]] = [n[i]!, n[i - 1]!];
    names = n;
  }
</script>

<Landscape />
<div class="gate">
  <form class="card paper" on:submit|preventDefault={start}>
    <h1 class="serif">{fresh ? 'Four at the table' : 'Names and rules'}</h1>
    {#each names as _, i}
      <div class="seat">
        <span class="wk" class:east={i === 0}>{windKanji(27 + i)}</span>
        <input bind:value={names[i]} maxlength="16" placeholder={windName(27 + i)} aria-label="{windName(27 + i)} player" autocomplete="off" />
        {#if fresh && i}<button type="button" class="swap" aria-label="Swap {windName(27 + i)} and {windName(26 + i)}" on:click={() => swap(i)}>↑</button>{/if}
      </div>
    {/each}
    {#if known.length && free >= 0}
      <div class="known">{#each known as n (n)}<button type="button" on:click={() => seat(n)}>{n}</button>{/each}</div>
    {/if}
    <div class="rows">
      <div class="rrow">
        <span>Length</span>
        <div class="seg">
          <button type="button" class:on={rules.length === 'hanchan'} on:click={() => (rules.length = 'hanchan')}>Hanchan</button>
          <button type="button" class:on={rules.length === 'tonpuusen'} on:click={() => (rules.length = 'tonpuusen')}>East</button>
        </div>
      </div>
      <div class="rrow">
        <span>Start</span>
        <div class="seg">{#each STARTS as n}<button type="button" class:on={rules.start === n} on:click={() => (rules.start = n)}>{n.toLocaleString()}</button>{/each}</div>
      </div>
      <div class="rrow">
        <span>Uma</span>
        <div class="seg">{#each UMA as u}<button type="button" class:on={rules.uma[0] === u[0] && rules.uma[1] === u[1]} on:click={() => (rules.uma = u)}>{u[0] ? `${u[0]}/${u[1]}` : 'No'}</button>{/each}</div>
      </div>
      <div class="rrow">
        <span>Ends below 0</span>
        <div class="seg">
          <button type="button" class:on={rules.bust} on:click={() => (rules.bust = true)}>Yes</button>
          <button type="button" class:on={!rules.bust} on:click={() => (rules.bust = false)}>No</button>
        </div>
      </div>
      <div class="rrow">
        <span>Sound</span>
        <div class="seg">
          <button type="button" class:on={$soundOn} aria-label="Sound on" on:click={() => $soundOn || toggleSound()}>On</button>
          <button type="button" class:on={!$soundOn} aria-label="Sound off" on:click={() => $soundOn && toggleSound()}>Off</button>
        </div>
      </div>
    </div>
    <div class="foot">
      {#if back}<button type="button" class="btn" on:click={() => dispatch('back')}>Back</button>{:else}<a class="btn" href="./">Close</a>{/if}
      <button class="btn primary">{fresh ? 'Start' : 'Save'}</button>
    </div>
  </form>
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
    padding: 20px 18px;
    border-radius: 18px;
  }
  h1 {
    margin: 0 0 14px;
    font-size: 25px;
    font-weight: 800;
    text-align: center;
  }
  .seat {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 8px;
  }
  .wk {
    width: 28px;
    text-align: center;
    font-family: var(--brush);
    font-size: 24px;
    line-height: 1;
    color: var(--muted);
  }
  .wk.east {
    color: var(--accent);
  }
  input {
    flex: 1;
    min-width: 0;
    height: 44px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--panel-2);
    color: var(--text);
    font-size: 16px;
  }
  .swap {
    width: 44px;
    height: 44px;
    flex: none;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: none;
    color: var(--muted);
    font-size: 17px;
  }
  .known {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 12px 0 0 38px;
  }
  .known button {
    max-width: 100%;
    min-height: 40px;
    padding: 0 12px;
    overflow: hidden;
    text-overflow: ellipsis;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: none;
    color: var(--text);
    font-family: var(--serif);
    font-size: 15px;
  }
  .rows {
    display: grid;
    gap: 8px;
    margin: 16px 0 18px;
  }
  .rrow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 14px;
  }
  .seg {
    display: flex;
    border: 1px solid var(--line);
    border-radius: 9px;
    overflow: hidden;
  }
  .seg button {
    min-width: 48px;
    min-height: 40px;
    padding: 0 10px;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 14px;
    font-weight: 600;
  }
  .seg button + button {
    border-left: 1px solid var(--line);
  }
  .seg button.on {
    background: var(--panel-2);
    color: var(--text);
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .foot {
    display: grid;
    grid-template-columns: 1fr 2fr;
    gap: 10px;
  }
  .foot .btn {
    padding: 13px;
    text-align: center;
    text-decoration: none;
  }
</style>
