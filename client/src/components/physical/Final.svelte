<script lang="ts">
  /** The final places, what they did to each player's Elo, and the scores hand by hand. */
  import { createEventDispatcher, onMount } from 'svelte';
  import { backOut } from 'svelte/easing';
  import { fly } from 'svelte/transition';
  import Landscape from '../Landscape.svelte';
  import ScoreGraph from '../ScoreGraph.svelte';
  import Seal from '../Seal.svelte';
  import { haptic, reducedMotion, shake } from '../../lib/fx';
  import { standings, type Game, type play } from '../../lib/physical';
  import { keyOf, ratings } from '../../lib/players';
  import { play as sound } from '../../lib/sound';

  export let game: Game;
  export let state: ReturnType<typeof play>;
  /** seen before: no ceremony */
  export let quiet = false;
  const dispatch = createEventDispatcher<{ rounds: void; on: void; new: void }>();
  const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(1);
  const KANJI = ['一', '二', '三', '四'];
  const still = quiet || reducedMotion();
  /** last place first, the winner at the end */
  const wait = (i: number) => (still ? 0 : 250 + (3 - i) * 220);

  $: places = standings(game, state.now);
  $: elo = $ratings.change.get(game.id);
  let follow: number | null = null;
  $: scores = [...state.steps.map((s) => s.before.scores), state.now.scores];

  onMount(() => {
    if (quiet) return;
    const t = setTimeout(() => (sound('win'), haptic([30, 40, 80]), shake()), wait(0) + 350);
    return () => clearTimeout(t);
  });
</script>

<Landscape />
<div class="gate">
  <div class="card paper">
    <Seal text="終局" tone="sumi" size={58} slam />
    <ol>
      {#each places as p, i (p.seat)}
        {@const c = elo?.get(keyOf(game.names[p.seat] ?? ''))}
        <li class:first={i === 0} in:fly={{ y: 24, duration: still ? 0 : 420, delay: wait(i), easing: backOut }}>
          <button aria-pressed={(follow ?? places[0]?.seat) === p.seat} on:click={() => (follow = p.seat)}>
            <span class="i">{#if i === 0}<Seal text="一位" tone="gold" size={48} slam delay={wait(0) + 200} />{:else}{KANJI[i]}{/if}</span>
            <span class="n">
              <b class="serif">{game.names[p.seat]}</b>
              <span class="s">{p.score.toLocaleString().replace('-', '−')}{#if c}<span class="elo">Elo {c.elo} <em class:down={c.by < 0}>{c.by < 0 ? '−' : '+'}{Math.abs(c.by)}</em></span>{/if}</span>
            </span>
            <strong class="serif" class:down={p.final < 0}>{signed(p.final)}</strong>
          </button>
        </li>
      {/each}
    </ol>
    {#if state.steps.length > 1}
      <div class="graph"><ScoreGraph names={game.names} {scores} rounds={state.steps.map((s) => s.before)} focus={follow ?? places[0]?.seat ?? 0} /></div>
    {/if}
    <button class="btn primary" on:click={() => dispatch('new')}>New game</button>
    <div class="two">
      <button class="btn" on:click={() => dispatch('rounds')}>Rounds</button>
      <button class="btn" on:click={() => dispatch('on')}>Play on</button>
      <a class="btn" href="./?players">Players</a>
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
    max-width: 420px;
    margin: auto;
    padding: 20px 16px;
    border-radius: 18px;
    text-align: center;
  }
  ol {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 7px;
    list-style: none;
    margin: 14px 0;
    padding: 0;
  }
  li button {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 58px;
    padding: 6px 12px;
    border: 0;
    border-radius: 12px;
    background: color-mix(in srgb, var(--text) 4%, transparent);
    color: var(--text);
    text-align: left;
    font-variant-numeric: tabular-nums;
  }
  .first button {
    min-height: 72px;
    background: color-mix(in srgb, var(--gold) 10%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--gold) 45%, transparent);
  }
  .i {
    width: 48px;
    flex: none;
    text-align: center;
    font-family: var(--brush);
    font-size: 27px;
    line-height: 1;
    color: var(--muted);
  }
  .n {
    flex: 1;
    min-width: 0;
  }
  .n b {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 17px;
  }
  .first b {
    font-size: 21px;
  }
  .s {
    color: var(--muted);
    font-size: 12.5px;
  }
  .elo {
    display: inline-block;
    margin-left: 10px;
  }
  em {
    font-style: normal;
    font-weight: 700;
    color: var(--good);
  }
  strong {
    font-size: 19px;
    color: var(--good);
  }
  .first strong {
    font-size: 25px;
    color: var(--gold);
  }
  em.down,
  strong.down {
    color: var(--bad);
  }
  .graph {
    margin-bottom: 14px;
    padding-top: 10px;
    border-top: 1px solid var(--line);
  }
  .btn {
    width: 100%;
    padding: 13px 4px;
    text-align: center;
    text-decoration: none;
  }
  .two {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
    margin-top: 8px;
  }
  .two .btn {
    font-size: 14px;
  }
</style>
