<script lang="ts">
  /** A reading card or a quiz, on paper over the landscape. */
  import Tile from '../Tile.svelte';
  import Seal from '../Seal.svelte';
  import Landscape from '../Landscape.svelte';
  import { kinds } from '../../lib/course/runner';
  import type { Beat } from '../../lib/course/runner';
  import { haptic } from '../../lib/fx';

  export let beat: Extract<Beat, { kind: 'card' | 'quiz' }>;
  /** lesson title, and where we are in it */
  export let lesson: string;
  export let step: number;
  export let steps: number;
  export let onNext: () => void;
  export let onClose: () => void;

  let picked: number | null = null;
  // a new card clears the answer (only when the card really changes)
  let shown: typeof beat | null = null;
  $: if (beat !== shown) {
    shown = beat;
    picked = null;
  }

  /** a row like '56p + 4p': tiles, with "+" kept as a gap */
  function row(s: string): (number | '+')[] {
    return s.split(/\s+/).flatMap((part): (number | '+')[] => (part === '+' ? ['+'] : kinds(part)));
  }
  function pick(i: number) {
    if (picked !== null || beat.kind !== 'quiz') return;
    picked = i;
    haptic(i === beat.answer ? 15 : [30, 40, 30]);
  }
</script>

<Landscape />
<div class="wrap">
  <div class="card paper">
    <header>
      <Seal text="教" size={40} />
      <span class="lt">{lesson}</span>
      <span class="dots" aria-label="step {step + 1} of {steps}">
        {#each Array(steps) as _, i}<i class:on={i <= step}></i>{/each}
      </span>
      <button class="x" on:click={onClose} aria-label="back to the lessons">×</button>
    </header>

    {#if beat.kind === 'card'}
      <h2 class="serif">{beat.title}</h2>
      {#each beat.body as p}<p>{p}</p>{/each}
      {#if beat.tiles}
        <div class="rows">
          {#each beat.tiles as r}
            <div class="row">
              {#each row(r) as t}
                {#if t === '+'}<span class="plus">+</span>{:else}<Tile kind={t} size={30} />{/if}
              {/each}
            </div>
          {/each}
        </div>
      {/if}
      <button class="btn primary next" on:click={onNext}>Next ▸</button>
    {:else}
      <h2 class="serif">{beat.q}</h2>
      {#if beat.tilesShown}
        <div class="rows shown">
          {#each beat.tilesShown as r}<div class="row">{#each row(r) as t}{#if t !== '+'}<Tile kind={t} size={44} />{/if}{/each}</div>{/each}
        </div>
      {/if}
      <div class="opts">
        {#each beat.options as o, i}
          <button
            class="opt"
            class:right={picked !== null && i === beat.answer}
            class:wrong={picked === i && i !== beat.answer}
            disabled={picked !== null}
            on:click={() => pick(i)}
          >
            {#if beat.tiles}
              <span class="row">{#each row(o) as t}{#if t !== '+'}<Tile kind={t} size={34} />{/if}{/each}</span>
            {:else}{o}{/if}
          </button>
        {/each}
      </div>
      {#if picked !== null}
        <p class="why" class:ok={picked === beat.answer}>
          <b>{picked === beat.answer ? 'Right.' : 'Not quite.'}</b> {beat.why}
        </p>
        <button class="btn primary next" on:click={onNext}>Next ▸</button>
      {/if}
    {/if}
  </div>
</div>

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
    padding: 18px 22px 22px;
  }
  header {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 6px;
  }
  .lt {
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 2px;
    text-transform: uppercase;
    color: var(--muted);
  }
  .dots {
    display: flex;
    gap: 4px;
    margin-left: auto;
  }
  .dots i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--text) 18%, transparent);
  }
  .dots i.on {
    background: var(--shu);
  }
  .x {
    background: none;
    border: 0;
    color: var(--muted);
    font-size: 24px;
    line-height: 1;
    padding: 0 0 0 6px;
    cursor: pointer;
  }
  h2 {
    font-size: 24px;
    font-weight: 800;
    margin: 10px 0 10px;
  }
  p {
    line-height: 1.5;
    margin: 0 0 10px;
  }
  .rows {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 14px 0 4px;
  }
  .rows.shown {
    align-items: center;
    margin: 4px 0 14px;
  }
  .row {
    display: flex;
    gap: 3px;
    flex-wrap: wrap;
    align-items: center;
  }
  .plus {
    font-weight: 800;
    color: var(--muted);
    padding: 0 6px;
  }
  .opts {
    display: flex;
    gap: 10px;
    justify-content: center;
    flex-wrap: wrap;
    margin: 8px 0 12px;
  }
  .opt {
    background: var(--panel-2);
    border: 2px solid transparent;
    border-radius: 12px;
    padding: 10px;
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  /* tiles are disabled buttons, which swallow clicks: let the answer take them */
  .opt :global(.tile) {
    pointer-events: none;
  }
  .opt.right {
    border-color: var(--good);
  }
  .opt.wrong {
    border-color: var(--bad);
  }
  .opt:disabled {
    cursor: default;
  }
  .why {
    border-left: 4px solid var(--bad);
    padding-left: 10px;
  }
  .why.ok {
    border-left-color: var(--good);
  }
  .next {
    width: 100%;
    padding: 12px;
    margin-top: 10px;
  }
</style>
