<script lang="ts">
  // Leaves for one bamboo sprig: [x, y, angle, length]
  const LEAVES: [number, number, number, number][] = [
    [62, 40, -28, 58], [62, 40, 8, 64], [62, 40, 38, 50],
    [40, 96, -150, 54], [40, 96, -118, 62], [40, 96, 172, 44],
    [70, 150, 14, 48], [70, 150, -16, 56],
  ];
  const leaf = (len: number) => `M0 0 C ${len * 0.2} ${-len * 0.13}, ${len * 0.62} ${-len * 0.11}, ${len} 0 C ${len * 0.62} ${len * 0.07}, ${len * 0.2} ${len * 0.1}, 0 0 Z`;
</script>

<!-- The mat's printed/painted layer: a seigaiha (wave) border band, the dyer's
     uneven colour, and two sumi-e bamboo sprigs in opposite corners. -->
<div class="art" aria-hidden="true">
  <svg class="print" width="100%" height="100%">
    <defs>
      <pattern id="seigaiha" width="28" height="14" patternUnits="userSpaceOnUse">
        {#each [[0, 0], [28, 0], [14, 7], [0, 14], [28, 14], [14, 21]] as [cx, cy]}
          <g transform="translate({cx} {cy})">
            <circle r="14" class="scale" />
            <circle r="10.5" class="ring" />
            <circle r="7" class="ring" />
            <circle r="3.5" class="ring" />
          </g>
        {/each}
      </pattern>
    </defs>
    <!-- the border band: four strips printed with waves -->
    <g class="band">
      <rect width="100%" height="22" fill="url(#seigaiha)" />
      <rect y="100%" transform="translate(0 -22)" width="100%" height="22" fill="url(#seigaiha)" />
      <rect width="22" height="100%" fill="url(#seigaiha)" />
      <rect x="100%" transform="translate(-22 0)" width="22" height="100%" fill="url(#seigaiha)" />
    </g>
  </svg>
  <!-- inner rule just inside the band, like a printed frame -->
  <div class="rule"></div>

  {#each ['tr', 'bl'] as corner}
    <svg class="bamboo {corner}" viewBox="0 0 160 200">
      <g class="ink">
        <!-- stalk: segments with nodes -->
        <path d="M84 -10 C 82 40, 76 90, 64 210" class="stalk" />
        {#each [36, 92, 150] as y}<path d="M{78 - y * 0.08} {y} l 14 -2" class="node" />{/each}
        <!-- twigs -->
        <path d="M80 36 C 74 38, 68 39, 62 40" class="twig" />
        <path d="M74 92 C 60 92, 50 94, 40 96" class="twig" />
        <path d="M68 150 C 70 150, 70 150, 70 150" class="twig" />
        {#each LEAVES as [x, y, a, len]}
          <path d={leaf(len)} transform="translate({x} {y}) rotate({a})" class="leaf" />
        {/each}
      </g>
    </svg>
  {/each}
</div>

<style>
  .art {
    position: absolute;
    inset: 0;
    pointer-events: none;
    border-radius: inherit;
    overflow: hidden;
    z-index: 0;
  }
  .print {
    position: absolute;
    inset: 0;
  }
  /* each scale is filled with the cloth colour so it hides the one behind it;
     the whole band is then printed faintly as one layer */
  .scale {
    fill: var(--felt-edge);
    stroke: #f4ecdc;
    stroke-width: 1.1;
  }
  .ring {
    fill: none;
    stroke: #f4ecdc;
    stroke-width: 1.1;
  }
  .band {
    opacity: 0.1;
  }
  .rule {
    position: absolute;
    inset: 26px;
    border-radius: 10px;
    border: 1px solid #f4ecdc17;
  }
  .bamboo {
    position: absolute;
    width: 132px;
    height: 165px;
    opacity: 0.2;
  }
  .bamboo.tr {
    top: 16px;
    right: 14px;
  }
  .bamboo.bl {
    bottom: 16px;
    left: 14px;
    transform: rotate(180deg);
  }
  .ink {
    filter: url(#ink-brush);
  }
  .stalk {
    fill: none;
    stroke: #f4ecdc;
    stroke-width: 9;
    stroke-linecap: round;
  }
  .node {
    stroke: #0b1915;
    stroke-width: 3;
    stroke-linecap: round;
  }
  .twig {
    fill: none;
    stroke: #f4ecdc;
    stroke-width: 2.2;
    stroke-linecap: round;
  }
  .leaf {
    fill: #f4ecdc;
  }
</style>
