<script lang="ts">
  /**
   * A seat's turn clock, drawn only once the free time is spent: a thin
   * vermilion bar under the seat that burns down through the bank. Pure CSS
   * (one transform animation) — nothing ticks in JS.
   */
  export let clock: { baseEnd: number; bankEnd: number; bank: number } | undefined;
  $: now = Date.now();
  $: delay = clock ? Math.max(0, clock.baseEnd - now) : 0;
  $: left = clock ? Math.max(0, clock.bankEnd - Math.max(now, clock.baseEnd)) : 0;
  // where the bar starts: full bank = full width
  $: start = clock && clock.bank > 0 ? left / clock.bank : 0;
</script>

{#if clock && left > 0}
  {#key clock.bankEnd}
    <span class="clk" style="--delay:{delay}ms;--dur:{left}ms;--start:{start}" aria-hidden="true"></span>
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
