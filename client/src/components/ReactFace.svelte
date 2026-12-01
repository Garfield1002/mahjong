<script lang="ts">
  /**
   * The four react stamps, drawn in the table's ink & paper: a paper disc in a
   * brushed ink ring, sumi features and shu accents (love, laugh, shocked, angry).
   */
  export let r: number;
  export let size = 56;
</script>

<svg class="face" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
  <!-- paper disc, and a brushed ring that thickens where the brush lands -->
  <circle cx="31" cy="32" r="25" fill="#f2e8d4" />
  <path d="M43.5 10.8 A24.5 24.5 0 1 0 54.6 25.5" fill="none" stroke="#17130f" stroke-width="3.6" stroke-linecap="round" />
  <path d="M44 11.4 Q50.5 15.5 54 23" fill="none" stroke="#17130f" stroke-width="1.6" stroke-linecap="round" opacity="0.7" />

  <g fill="none" stroke="#17130f" stroke-linecap="round" stroke-linejoin="round">
    {#if r === 0}
      <!-- love: heart eyes, a wide smile, blushing -->
      <g stroke-width="1.05">
        <path transform="translate(21 28) scale(1.25)" d="M0 4 C-7 -1 -5.5 -7.5 0 -3.6 C5.5 -7.5 7 -1 0 4 Z" fill="#c8402a" />
        <path transform="translate(41 28) scale(1.25)" d="M0 4 C-7 -1 -5.5 -7.5 0 -3.6 C5.5 -7.5 7 -1 0 4 Z" fill="#c8402a" />
      </g>
      <path d="M19.5 37 Q31 39 42.5 37 Q41 48.5 31 48.5 Q21 48.5 19.5 37 Z" fill="#17130f" stroke="none" />
      <path d="M25 45 Q31 41.5 37 45 Q34.5 48 31 48 Q27.5 48 25 45 Z" fill="#c8402a" stroke="none" />
      <ellipse cx="14" cy="36" rx="3.4" ry="2" fill="#c8402a" stroke="none" opacity="0.45" />
      <ellipse cx="48" cy="36" rx="3.4" ry="2" fill="#c8402a" stroke="none" opacity="0.45" />
    {:else if r === 1}
      <!-- laugh: eyes squeezed shut, mouth wide open -->
      <g stroke-width="3">
        <path d="M17.5 27.5 Q22 20.5 26.5 27.5" /><path d="M35.5 27.5 Q40 20.5 44.5 27.5" />
      </g>
      <path d="M19 34.5 Q31 36.5 43 34.5 Q42 49.5 31 49.5 Q20 49.5 19 34.5 Z" fill="#17130f" stroke-width="2" />
      <path d="M24.5 45.5 Q31 40.5 37.5 45.5 Q35 49 31 49 Q27 49 24.5 45.5 Z" fill="#c8402a" stroke="none" />
      <ellipse cx="14.5" cy="34" rx="3.4" ry="2" fill="#c8402a" stroke="none" opacity="0.45" />
      <ellipse cx="47.5" cy="34" rx="3.4" ry="2" fill="#c8402a" stroke="none" opacity="0.45" />
      <path d="M47.5 24 Q50.5 28.5 48.5 30 Q46 30.5 47.5 24 Z" fill="#c8402a" stroke="none" opacity="0.8" />
    {:else if r === 2}
      <!-- shocked: lines of dread, wide eyes, a dropped jaw -->
      <g stroke-width="2" opacity="0.75">
        <path d="M22 9.5 V16" /><path d="M27 8.5 V17.5" /><path d="M32 8.3 V16" /><path d="M37 8.8 V14.5" />
      </g>
      <g stroke-width="2.4">
        <path d="M15.5 19.5 Q20.5 15.5 25.5 18.5" /><path d="M36.5 18.5 Q41.5 15.5 46.5 19.5" />
      </g>
      <circle cx="21" cy="27.5" r="5" fill="#fffaf0" stroke-width="2.4" />
      <circle cx="41" cy="27.5" r="5" fill="#fffaf0" stroke-width="2.4" />
      <circle cx="21" cy="28" r="1.7" fill="#17130f" stroke="none" />
      <circle cx="41" cy="28" r="1.7" fill="#17130f" stroke="none" />
      <ellipse cx="31" cy="43.5" rx="4.6" ry="6.6" fill="#17130f" stroke="none" />
      <path d="M50 30 Q53.5 35.5 51 37.5 Q47.5 37.5 50 30 Z" fill="#fffaf0" stroke-width="1.6" />
    {:else}
      <!-- angry: brows down, a scowl, and a red vein mark -->
      <g stroke-width="3.6">
        <path d="M15.5 22 L26.5 27" /><path d="M46.5 22 L35.5 27" />
      </g>
      <ellipse cx="21.5" cy="31" rx="2.3" ry="2.6" fill="#17130f" stroke="none" />
      <ellipse cx="40.5" cy="31" rx="2.3" ry="2.6" fill="#17130f" stroke="none" />
      <path d="M21.5 46 Q31 38.5 40.5 46" stroke-width="3" />
      <path d="M24.5 44.2 L24.5 41.8 M31 40.6 V42 M37.5 44.2 V41.8" stroke-width="1.4" opacity="0.6" />
      <g stroke="#c8402a" stroke-width="2.4">
        <path d="M43 10.5 Q46.5 14 43 17.5" /><path d="M53 10.5 Q49.5 14 53 17.5" />
        <path d="M44.5 9 Q48 12.5 51.5 9" /><path d="M44.5 19 Q48 15.5 51.5 19" />
      </g>
    {/if}
  </g>

</svg>

<style>
  .face {
    display: block;
    overflow: visible;
  }
</style>
