<script lang="ts">
  /** The keyboard, on one card: opened with ? (or the keys chip on a desktop). */
  import { keyHelp, uiScale } from '../lib/ui';

  const GROUPS: [string, [string, string][]][] = [
    ['Your tiles: the number row, left to right', [
      ['` 1 … = ⌫', 'pick that tile'],
      ['Shift + tile', 'throw it (or queue it)'],
      ['Alt + tile', 'start a group; then tile keys add or remove'],
      ['G', 'a group on the picked tile'],
      ['Enter Esc', 'close the group'],
    ]],
    ['Your turn', [
      ['← →', 'pick a tile'],
      ['Home End', 'first / last tile'],
      ['↑ Enter Space', 'throw it'],
      ['D', 'throw the tile you drew'],
      ['T', 'tsumo'],
      ['R', 'riichi, then pick a tile'],
      ['K', 'kan'],
    ]],
    ['A call on offer', [
      ['1–9', 'the options, in order'],
      ['P C K', 'pon, chi, kan'],
      ['R', 'ron'],
      ['Esc X', 'pass'],
    ]],
    ['Any time', [
      ['Shift + ↑ → ↓ ←', 'react: love, laugh, shocked, angry'],
      ['W A', 'the win and auto chips'],
      ['S', 'sort your hand'],
      ['M', 'sound'],
      ['L', 'tile labels'],
      ['H', 'the coach: seal, strategy, + tactics'],
      ['Enter', 'Next, on the result'],
      ['?', 'this card'],
    ]],
  ];
</script>

{#if $keyHelp}
  <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
  <div class="scrim" on:click={() => keyHelp.set(false)}>
    <!-- zoomed up on a big screen, never past the window's height -->
    <div class="card paper" style={$uiScale > 1 ? `zoom:${Math.min($uiScale, 1.4)};max-height:${Math.round(90 / Math.min($uiScale, 1.4))}vh` : undefined} role="dialog" aria-label="keyboard" on:click|stopPropagation>
      <button class="x" aria-label="close" on:click={() => keyHelp.set(false)}>×</button>
      {#each GROUPS as [title, rows]}
        <h3>{title}</h3>
        <dl>
          {#each rows as [keys, what]}
            <dt>{#each keys.split(' ') as key}{#if key === '+' || key === '…'}<i>{key}</i>{:else}<kbd>{key}</kbd>{/if}{/each}</dt>
            <dd>{what}</dd>
          {/each}
        </dl>
      {/each}
    </div>
  </div>
{/if}

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 70;
    display: grid;
    place-items: center;
    background: #000a;
  }
  .card {
    position: relative;
    width: min(92vw, 460px);
    max-height: 90vh;
    overflow: auto;
    border-radius: 16px;
    padding: 18px 22px;
  }
  .x {
    position: absolute;
    top: 8px;
    right: 12px;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 22px;
    cursor: pointer;
  }
  h3 {
    margin: 10px 0 6px;
    font-size: 11px;
    letter-spacing: 2px;
    text-transform: uppercase;
    color: var(--muted);
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 6px 14px;
    margin: 0;
    align-items: center;
  }
  dt {
    display: flex;
    gap: 4px;
    justify-content: flex-end;
  }
  dt i {
    font-style: normal;
    color: var(--muted);
  }
  dd {
    margin: 0;
    font-size: 14px;
  }
  kbd {
    font: inherit;
    font-size: 12px;
    font-weight: 800;
    padding: 2px 7px;
    border-radius: 5px;
    border: 1px solid color-mix(in srgb, var(--text) 25%, transparent);
    border-bottom-width: 2px;
  }
</style>
