<script lang="ts">
  import { BASE } from '../lib/base';
</script>

<!-- The mat's printed/painted layer: a seigaiha (wave) border band, the dyer's
     uneven colour, and two sumi-e bamboo sprigs in opposite corners (baked images). -->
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

  <!-- brushed bamboo (pre-baked art/bamboo.svg: drawn once, no live filters) -->
  <img class="bamboo tr" src="{BASE}art/bamboo.svg" alt="" />
  <img class="bamboo bl" src="{BASE}art/bamboo.svg" alt="" />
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
</style>
