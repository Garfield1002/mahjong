<script lang="ts">
  /**
   * The coach's slip over the top of the mat: what to do now, a correction, or
   * a tip. It sits where the board is (Table publishes its position) and never
   * touches the tray.
   */
  import { fly } from 'svelte/transition';

  export let text: string;
  /** say: an instruction; nope: a refused move; tip: practice-game advice */
  export let tone: 'say' | 'nope' | 'tip' = 'say';
  export let onNext: (() => void) | null = null;
  export let onHint: (() => void) | null = null;
  export let onClose: (() => void) | null = null;
</script>

{#key text}
  <div class="coach {tone}" role="status" in:fly={{ y: -10, duration: 220 }}>
    <span class="k" aria-hidden="true">{tone === 'nope' ? '否' : '師'}</span>
    <p>{text}</p>
    {#if onNext || onHint || onClose}
      <span class="acts">
        {#if onHint}<button class="b ghost" on:click={onHint}>Hint</button>{/if}
        {#if onNext}<button class="b" on:click={onNext}>Next ▸</button>{/if}
        {#if onClose}<button class="b x" on:click={onClose} aria-label="dismiss">×</button>{/if}
      </span>
    {/if}
  </div>
{/key}

<style>
  .coach {
    position: fixed;
    z-index: 35;
    top: calc(var(--board-top, 0px) + 8px);
    left: calc(var(--board-left, 0px) + 8px);
    /* room on the right for the lesson's close button */
    width: min(calc(var(--board-w, 100vw) - 56px), 520px);
    margin-left: max(0px, calc((var(--board-w, 100vw) - 56px - 520px) / 2));
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 8px;
    background: #f2e8d4;
    color: #17130f;
    border-left: 6px solid #2f6b5a;
    box-shadow: 0 10px 26px #000000a6;
  }
  .coach.nope {
    border-left-color: var(--shu);
  }
  .coach.tip {
    border-left-color: #a77b2c;
  }
  .k {
    font-family: var(--brush);
    font-size: 26px;
    line-height: 1;
    color: #2f6b5a;
    flex: none;
  }
  .nope .k {
    color: var(--shu);
  }
  .tip .k {
    color: #a77b2c;
  }
  p {
    margin: 2px 0 0;
    font-size: 15px;
    line-height: 1.4;
    flex: 1;
  }
  .acts {
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex: none;
  }
  .b {
    border: 0;
    border-radius: 6px;
    padding: 7px 12px;
    background: #2f6b5a;
    color: #fff6ea;
    font: inherit;
    font-size: 13px;
    font-weight: 800;
    cursor: pointer;
    white-space: nowrap;
  }
  .b.ghost {
    background: transparent;
    color: #2f6b5a;
    box-shadow: inset 0 0 0 1.5px #2f6b5a;
  }
  .b.x {
    background: transparent;
    color: #6b6151;
    font-size: 18px;
    padding: 2px 8px;
  }
</style>
