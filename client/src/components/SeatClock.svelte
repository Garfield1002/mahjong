<script lang="ts">
  /**
   * A seat's turn clock, drawn only once the free time is spent: a thin
   * vermilion bar under the seat that burns down through the bank, drawn to
   * scale against the bank the hand started with. Pure CSS (one transform
   * animation); it restarts only when a new decision starts.
   */
  import type { LocalClock } from '../lib/net';
  export let clock: LocalClock | undefined;

  // computed from the clock each time it changes (not once at mount)
  function bar(c: LocalClock) {
    const now = Date.now();
    const delay = Math.max(0, c.baseEnd - now);
    const left = Math.max(0, c.bankEnd - Math.max(now, c.baseEnd));
    return { delay, left, start: c.total > 0 ? Math.min(1, left / c.total) : 0 };
  }
  // fixed for the whole decision: later views mustn't nudge a running animation
  let b: ReturnType<typeof bar> | null = null;
  let shownId: number | null = null;
  $: if (!clock) {
    b = null;
    shownId = null;
  } else if (clock.id !== shownId) {
    shownId = clock.id;
    b = bar(clock);
  }
</script>

{#if clock && b && b.left > 0}
  {#key clock.id}
    <span class="clk" style="--delay:{b.delay}ms;--dur:{b.left}ms;--start:{b.start}" aria-hidden="true"></span>
  {/key}
{/if}

<style>
  .clk {
    position: absolute;
    left: 6px;
    right: 6px;
    bottom: -4px;
    height: 3px;
    border-radius: 2px;
    background: var(--shu);
    transform-origin: left center;
    transform: scaleX(var(--start));
    opacity: 0;
    /* hidden through the free time, then visible and burning down */
    animation:
      clkshow 1ms var(--delay) forwards,
      clkburn var(--dur) linear var(--delay) forwards;
  }
  @keyframes clkshow {
    to { opacity: 1; }
  }
  @keyframes clkburn {
    from { transform: scaleX(var(--start)); }
    to { transform: scaleX(0); }
  }
</style>
