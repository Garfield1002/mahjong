<script lang="ts">
  /**
   * A carved hanko seal: vermilion (shu) or ink (sumi), with brush kanji set
   * top-to-bottom. `slam` stamps it down onto the page.
   */
  export let text: string;
  export let tone: 'shu' | 'sumi' | 'gold' = 'shu';
  export let size = 96;
  export let slam = false;
  export let delay = 0;
  $: chars = [...text];
</script>

<span
  class="seal {tone}"
  class:slam
  style="--s:{size}px;--n:{chars.length};animation-delay:{delay}ms"
  aria-label={text}
>
  <span class="face"></span>
  <span class="glyphs" class:one={chars.length === 1}>
    {#each chars as ch}<span>{ch}</span>{/each}
  </span>
</span>

<style>
  .seal {
    position: relative;
    display: inline-grid;
    place-items: center;
    width: var(--s);
    height: var(--s);
    flex: none;
    transform: rotate(-5deg);
    --ink: var(--shu);
    --cut: #fff3e4;
  }
  .seal.sumi {
    --ink: #1a1713;
    --cut: #f1e7d4;
  }
  .seal.gold {
    --ink: #b8892f;
    --cut: #fff6dc;
  }
  /* the carved block: solid ink with a cut inner border and a rough edge */
  .face {
    position: absolute;
    inset: 0;
    border-radius: 14%;
    background:
      radial-gradient(120% 120% at 30% 25%, #ffffff1c, transparent 55%),
      var(--ink);
    box-shadow: inset 0 0 0 calc(var(--s) * 0.045) var(--ink), inset 0 0 0 calc(var(--s) * 0.07) var(--cut);
    filter: url(#ink-rough);
  }
  .glyphs {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    line-height: 0.92;
    color: var(--cut);
    font-family: var(--brush);
    font-size: calc(var(--s) * 0.82 / var(--n));
    filter: url(#ink-rough);
  }
  .glyphs.one {
    font-size: calc(var(--s) * 0.62);
  }
  /* stamped: drops from above, overshoots into the paper, settles crooked */
  .slam {
    animation: slam 0.5s cubic-bezier(0.3, 1.5, 0.5, 1) both;
  }
  @keyframes slam {
    0% { transform: scale(2.6) rotate(-16deg); opacity: 0; }
    45% { transform: scale(0.92) rotate(-4deg); opacity: 1; }
    70% { transform: scale(1.04) rotate(-5.5deg); }
    100% { transform: scale(1) rotate(-5deg); opacity: 1; }
  }
  @media (prefers-reduced-motion: reduce) {
    .slam { animation: none; }
  }
</style>
