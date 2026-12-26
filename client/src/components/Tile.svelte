<script lang="ts" context="module">
  import { BASE } from '../lib/base';

  // Map an engine tile `kind` (+red flag) to a composited tile image under /tiles.
  // 0-8 man, 9-17 pin, 18-26 sou, 27-33 honors (E S W N, haku hatsu chun).
  export function tileSrc(kind: number, red: boolean): string {
    if (kind >= 27) return `${BASE}tiles/z${kind - 26}.png`;
    const suit = kind < 9 ? 'm' : kind < 18 ? 'p' : 's';
    const rank = (kind % 9) + 1;
    const r = red && rank === 5 ? 'r' : '';
    return `${BASE}tiles/${suit}${rank}${r}.png`;
  }
</script>

<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { face } from '../lib/tiles';
  import { spotKind } from '../lib/groups';
  import { doraKinds } from '../lib/tiles';
  import { tileLabels, courseLabels, labelOf } from '../lib/ui';

  export let kind = 0;
  export let red = false;
  export let back = false;
  export let size = 44; // width in px
  export let dim = false;
  export let selected = false;
  export let rotate = 0; // degrees
  export let clickable = false;
  /** a tile that keeps you furiten: a red wash and glow (unlike the dora foil) */
  export let furi = false;
  /** an example (a yaku card): not a tile in this game, so no dora foil */
  export let plain = false;

  const dispatch = createEventDispatcher();
  $: f = face(kind);
  $: h = size * (4 / 3); // native tile art is 3:4
  $: src = back ? `${BASE}tiles/back.png` : tileSrc(kind, red);
  // easter egg: red fives and the current dora catch the light
  // each holo tile glints on its own beat, not in lockstep
  const glintDelay = new URLSearchParams(location.search).has('glint0') ? '0' : (Math.random() * 4).toFixed(2);
  $: holo = !back && !furi && !plain && ((red && kind < 27 && kind % 9 === 4) || $doraKinds.has(kind));
</script>

<button
  class="tile"
  class:dim
  class:selected
  class:clickable
  class:back
  class:spot={!back && $spotKind === kind}
  class:holo
  class:furi
  style="--mask:url({src});--gd:{glintDelay}s;width:{size}px;height:{h}px;transform:rotate({rotate}deg) translateY({selected ? -10 : 0}px);"
  disabled={!clickable}
  on:click={() => dispatch('click')}
  aria-label={back ? 'hidden tile' : f.main + f.sub}
>
  <img {src} alt="" draggable="false" />
  {#if ($tileLabels || $courseLabels) && !back && labelOf(kind)}
    <!-- 6 and 9 underlined: a tile upside down (an opposite pond) still reads right -->
    <span class="lbl" class:u69={labelOf(kind) === '6' || labelOf(kind) === '9'} aria-hidden="true" style="font-size:{Math.max(8, Math.round(size * 0.27))}px">{labelOf(kind)}</span>
  {:else if ($tileLabels || $courseLabels) && !back && kind >= 31}
    <!-- dragons: a dot in their colour (white, green, red) -->
    <span class="lbl" aria-hidden="true" style="font-size:{Math.max(8, Math.round(size * 0.27))}px"><i class="dot d{kind - 31}"></i></span>
  {/if}
  {#if holo}
    <span class="foil" aria-hidden="true"><i></i></span>
    <span class="shine" aria-hidden="true"><i></i></span>
  {:else if furi && !back}
    <span class="foil red" aria-hidden="true"></span>
  {/if}
</button>

<style>
  .tile {
    padding: 0;
    border: 0;
    background: none;
    display: inline-block;
    flex: none;
    line-height: 0;
    /* the shadow is a box-shadow on the tile's own rounded shape, not a
       drop-shadow filter: filters cost an offscreen pass per tile (~70 on
       screen), which made Firefox on phones lag */
    border-radius: 8.5% / 6.4%;
    box-shadow: 0 1px 1.5px rgba(0, 0, 0, 0.28);
    transition: transform 0.08s ease, box-shadow 0.1s ease;
  }
  .tile img {
    width: 100%;
    height: 100%;
    object-fit: fill;
    display: block;
    -webkit-user-drag: none;
  }
  .tile.dim {
    opacity: 0.5;
  }
  .tile.selected {
    box-shadow: 0 6px 8px rgba(0, 0, 0, 0.45);
  }
  .tile.clickable {
    cursor: pointer;
  }
  .tile.clickable:hover {
    transform: translateY(-4px);
  }
  .tile:disabled {
    cursor: default;
  }

  /* tile labels: a small index in the top-left corner, ink on the tile's own
     ivory, above the foil */
  .dot {
    display: block;
    width: 0.62em;
    height: 0.62em;
    margin: 0.19em 0.02em;
    border-radius: 50%;
  }
  .dot.d0 {
    background: #fff;
    box-shadow: inset 0 0 0 1.5px #2b3a42;
  }
  .dot.d1 {
    background: #1f8a4c;
  }
  .dot.d2 {
    background: #c0392b;
  }
  .lbl.u69 {
    text-decoration: underline;
    text-decoration-thickness: 0.12em;
    text-underline-offset: 0.08em;
  }
  .lbl {
    position: absolute;
    z-index: 3;
    top: 4%;
    left: 6%;
    font-family: var(--sans, system-ui), sans-serif;
    font-weight: 800;
    line-height: 1;
    color: #17130f;
    background: #fbf6ea;
    border-radius: 3px;
    padding: 0.08em 0.18em;
    pointer-events: none;
  }
  .tile {
    position: relative;
  }
  /* holographic foil, clipped to the tile's own silhouette.
     Performance: each layer is a STILL masked box (.foil / .shine) holding an
     oversized child that only moves by transform — the compositor slides it,
     nothing is repainted per frame. (Animating background-position on masked
     pseudo-elements repainted every frame and doubled tap latency on phones.)
     - .foil: fine rainbow bands, multiply, so they tint the white face;
     - .shine: a white glint sweeping across every few seconds, overlay, so
       the face flashes but the dark print stays readable. */
  .tile.holo {
    position: relative;
  }
  .foil,
  .shine {
    position: absolute;
    inset: 0;
    z-index: 1;
    overflow: hidden;
    pointer-events: none;
    -webkit-mask: var(--mask) center / 100% 100% no-repeat;
    mask: var(--mask) center / 100% 100% no-repeat;
  }
  .foil {
    mix-blend-mode: multiply;
    opacity: 0.42;
  }
  .shine {
    z-index: 2;
    mix-blend-mode: overlay;
  }
  .foil i,
  .shine i {
    position: absolute;
    display: block;
    will-change: transform;
  }
  .foil i {
    left: -150%;
    top: -150%;
    width: 400%;
    height: 400%;
    background: repeating-linear-gradient(
      115deg,
      #ff9fd8 0px,
      #ffd88a 9px,
      #9dffc4 18px,
      #8fdcff 27px,
      #c6a6ff 36px,
      #ff9fd8 45px
    );
    animation: foil 6s ease-in-out infinite alternate;
  }
  .shine i {
    left: 0;
    top: -50%;
    width: 60%;
    height: 200%;
    background: linear-gradient(
      90deg,
      transparent 0%,
      rgba(255, 255, 255, 0.7) 30%,
      #fff 45%,
      #fff 55%,
      rgba(255, 255, 255, 0.7) 70%,
      transparent 100%
    );
    transform: translateX(-120%) rotate(25deg);
    animation: glint 4s var(--gd, 0s) ease-in-out infinite;
  }
  /* furiten: unlike the dora's rainbow foil and glint, a flat vermilion wash
     that breathes, and a red glow around the tile: a warning, not a prize */
  .tile.furi {
    position: relative;
    filter: drop-shadow(0 0 2px #e8402a) drop-shadow(0 0 4px #e8402acc);
  }
  .foil.red {
    background: #e8402a;
    opacity: 0.5;
    animation: furibreath 1.4s ease-in-out infinite alternate;
  }
  @keyframes furibreath {
    from { opacity: 0.3; }
    to { opacity: 0.62; }
  }
  @keyframes foil {
    from { transform: translate(-12%, -12%); }
    to { transform: translate(12%, 12%); }
  }
  /* idle off-tile, then one quick pass left to right */
  @keyframes glint {
    0%, 58% { transform: translateX(-120%) rotate(25deg); }
    90%, 100% { transform: translateX(260%) rotate(25deg); }
  }
  @media (prefers-reduced-motion: reduce) {
    .foil i { animation: none; }
    .foil.red { animation: none; }
    .shine { display: none; }
  }
</style>
