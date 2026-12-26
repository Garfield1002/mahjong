<script lang="ts">
  /**
   * Ridges for the horizon, drawn once: a few sines for the mountain shapes and
   * a little seeded jitter for the brush, across a wide canvas (1 200 × 260) so
   * a wide screen sees the whole range and a phone its middle. Plain paths, no
   * live SVG filter: a filter stretched across a big screen renders blocky.
   */
  export let sun = true;
  const W = 1200;
  const H = 260;

  function rng(seed: number) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** one ridge line: peaks around `base`, up to `amp` high */
  function ridge(base: number, amp: number, seed: number): string {
    const r = rng(seed);
    const waves = [0, 1, 2].map((i) => ({ f: (0.004 + r() * 0.004) * (i + 1) * 1.7, p: r() * 6.28, w: 1 / (i + 1) }));
    const pts: string[] = [];
    for (let x = 0; x <= W; x += 6) {
      let h = 0;
      for (const w of waves) h += w.w * Math.sin(x * w.f + w.p);
      // sharpen the crests (mountains, not hills), and a touch of brush
      const crest = Math.pow(Math.max(0, (h + 1.6) / 3.2), 1.6);
      const y = base - amp * crest + (r() - 0.5) * 2.2;
      pts.push(`${x} ${y.toFixed(1)}`);
    }
    return `M0 ${H} L${pts.join(' L')} L${W} ${H} Z`;
  }

  const ridges = [ridge(150, 70, 11), ridge(186, 52, 23), ridge(216, 34, 37)];
</script>

<!-- A sumi-e horizon behind the lobby: ridges washed in ink, and a vermilion
     sun low in the sky. -->
<div class="land" aria-hidden="true">
  <svg viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMax slice">
    {#if sun}<circle class="sun" cx="660" cy="130" r="19" />{/if}
    {#each ridges as d, i}<path class="r{i + 1}" {d} />{/each}
  </svg>
</div>

<style>
  .land {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    height: min(46vh, 420px);
    pointer-events: none;
    color: var(--text);
    z-index: 0;
  }
  svg {
    width: 100%;
    height: 100%;
    display: block;
  }
  .sun {
    fill: var(--shu);
    opacity: 0.55;
  }
  path {
    fill: currentColor;
  }
  .r1 { opacity: 0.06; }
  .r2 { opacity: 0.09; }
  .r3 { opacity: 0.14; }
  @media (prefers-color-scheme: light) {
    .land { color: #2a241c; }
    .r1 { opacity: 0.1; }
    .r2 { opacity: 0.15; }
    .r3 { opacity: 0.22; }
    .sun { opacity: 0.7; }
  }
</style>
