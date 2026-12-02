<script lang="ts">
  /**
   * Learn to play: ten short lessons for someone who has never played, then a
   * practice game against bots with a coach. Everything runs on this device.
   */
  import Landscape from '../Landscape.svelte';
  import Seal from '../Seal.svelte';
  import LessonView from './LessonView.svelte';
  import PracticeView from './PracticeView.svelte';
  import { LESSONS } from '../../lib/course/lessons';
  import { finished, finish } from '../../lib/course/progress';
  import { tileLabels, toggleLabels } from '../../lib/ui';
  import Tile from '../Tile.svelte';

  // /?learn=app opens the app tour straight away (for players who know the game)
  let open: string | null = new URLSearchParams(location.search).get('learn') || null; // a lesson id, or 'practice'

  const GAME = LESSONS.filter((l) => !l.app);
  const APP = LESSONS.filter((l) => l.app);

  $: lesson = LESSONS.find((l) => l.id === open) ?? null;
  $: nextUp = LESSONS.find((l) => !$finished.includes(l.id))?.id ?? 'practice';

  function done(id: string) {
    finish(id);
    const i = LESSONS.findIndex((l) => l.id === id);
    open = null;
    // straight on to the next lesson
    const nxt = LESSONS[i + 1];
    if (nxt) setTimeout(() => (open = nxt.id), 0);
  }
</script>

{#if lesson}
  {#key lesson.id}
    <LessonView {lesson} onDone={() => done(lesson.id)} onClose={() => (open = null)} />
  {/key}
{:else if open === 'practice'}
  <PracticeView onClose={() => (open = null)} />
{:else}
  <Landscape />
  <div class="wrap">
    <div class="card paper">
      <header>
        <Seal text="教" size={52} slam />
        <div>
          <h1 class="serif">Learn to play</h1>
          <p class="sub">Ten short lessons, a tour of the app, then a game with a coach.</p>
        </div>
      </header>
      <ol>
        {#each GAME as l, i}
          {@const isDone = $finished.includes(l.id)}
          <li>
            <button class="row" class:done={isDone} class:next={nextUp === l.id} on:click={() => (open = l.id)}>
              <span class="n">{isDone ? '✓' : i + 1}</span>
              <span class="t"><b>{l.title}</b><small>{l.blurb}</small></span>
              {#if nextUp === l.id}<span class="go">▸</span>{/if}
            </button>
          </li>
        {/each}
        <li class="sect">This app</li>
        {#each APP as l}
          {@const isDone = $finished.includes(l.id)}
          <li>
            <button class="row app" class:done={isDone} class:next={nextUp === l.id} on:click={() => (open = l.id)}>
              <span class="n">{isDone ? '✓' : '手'}</span>
              <span class="t"><b>{l.title}</b><small>{l.blurb}</small></span>
              {#if nextUp === l.id}<span class="go">▸</span>{/if}
            </button>
          </li>
        {/each}
        <li class="sect">Play</li>
        <li>
          <button class="row practice" class:next={nextUp === 'practice'} on:click={() => (open = 'practice')}>
            <span class="n">対</span>
            <span class="t"><b>Practice game</b><small>A short game against three bots, with a coach</small></span>
            {#if nextUp === 'practice'}<span class="go">▸</span>{/if}
          </button>
        </li>
      </ol>
      <button class="labels" class:on={$tileLabels} aria-pressed={$tileLabels} on:click={toggleLabels}>
        <Tile kind={1} size={20} /><Tile kind={28} size={20} />
        <span>Tile labels <b>{$tileLabels ? 'on' : 'off'}</b></span>
      </button>
      <a class="home" href="/">Play with friends ▸</a>
    </div>
  </div>
{/if}

<style>
  .wrap {
    position: relative;
    z-index: 1;
    display: grid;
    place-items: center;
    min-height: 100%;
    padding: 18px;
  }
  .card {
    width: 100%;
    max-width: 440px;
    border-radius: 18px;
    padding: 20px 18px 16px;
  }
  header {
    display: flex;
    align-items: center;
    gap: 14px;
    margin: 0 4px 14px;
  }
  h1 {
    margin: 0;
    font-size: 28px;
    font-weight: 800;
  }
  .sub {
    margin: 2px 0 0;
    color: var(--muted);
    font-size: 14px;
  }
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .row {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 9px 12px;
    border-radius: 10px;
    border: 1px solid transparent;
    background: var(--panel-2);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .row.next {
    border-color: var(--shu);
  }
  .n {
    flex: none;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-weight: 800;
    font-size: 14px;
    background: color-mix(in srgb, var(--text) 10%, transparent);
  }
  .done .n {
    background: var(--good);
    color: #10251c;
  }
  .sect {
    margin: 8px 4px 0;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 2px;
    text-transform: uppercase;
    color: var(--muted);
  }
  .app:not(.done) .n {
    font-family: var(--brush);
  }
  .practice .n {
    font-family: var(--brush);
    background: var(--shu);
    color: #fff6ea;
  }
  .t {
    display: flex;
    flex-direction: column;
    line-height: 1.25;
    flex: 1;
  }
  .t small {
    color: var(--muted);
    font-size: 12.5px;
  }
  .go {
    color: var(--shu);
    font-weight: 800;
  }
  .labels {
    display: flex;
    align-items: center;
    gap: 4px;
    margin: 14px auto 0;
    padding: 6px 12px;
    border: 1px solid color-mix(in srgb, var(--text) 18%, transparent);
    border-radius: 999px;
    background: none;
    color: var(--muted);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }
  .labels span {
    margin-left: 6px;
  }
  .labels.on {
    border-color: var(--shu);
    color: var(--text);
  }
  .home {
    display: block;
    text-align: center;
    margin-top: 14px;
    color: var(--muted);
    font-size: 14px;
    font-weight: 700;
    text-decoration: none;
  }
</style>
