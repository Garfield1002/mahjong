<script lang="ts" context="module">

  // Map an engine tile `kind` (+red flag) to a composited tile image under /tiles.
  // 0-8 man, 9-17 pin, 18-26 sou, 27-33 honors (E S W N, haku hatsu chun).
  export function tileSrc(kind: number, red: boolean): string {
    if (kind >= 27) return `/tiles/z${kind - 26}.png`;
    const suit = kind < 9 ? 'm' : kind < 18 ? 'p' : 's';
    const rank = (kind % 9) + 1;
    const r = red && rank === 5 ? 'r' : '';
    return `/tiles/${suit}${rank}${r}.png`;
  }
</script>

<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { face } from '../lib/tiles';
  import { spotKind } from '../lib/groups';
  import { doraKinds } from '../lib/tiles';

  export let kind = 0;
  export let red = false;
  export let back = false;
  export let size = 44; // width in px
  export let dim = false;
  export let selected = false;
  export let rotate = 0; // degrees
  export let clickable = false;

  const dispatch = createEventDispatcher();
  $: f = face(kind);
  $: h = size * (4 / 3); // native tile art is 3:4
  $: src = back ? '/tiles/back.png' : tileSrc(kind, red);
  // easter egg: red fives and the current dora catch the light
  // each holo tile glints on its own beat, not in lockstep
  const glintDelay = new URLSearchParams(location.search).has('glint0') ? '0' : (Math.random() * 4).toFixed(2);
  $: holo = !back && ((red && kind < 27 && kind % 9 === 4) || $doraKinds.has(kind));
</script>

<button
  class="tile"
  class:dim
  class:selected
  class:clickable
  class:back
  class:spot={!back && $spotKind === kind}
  class:holo
  style="--mask:url({src});--gd:{glintDelay}s;width:{size}px;height:{h}px;transform:rotate({rotate}deg) translateY({selected ? -10 : 0}px);"
  disabled={!clickable}
  on:click={() => dispatch('click')}
  aria-label={back ? 'hidden tile' : f.main + f.sub}
>
  <img {src} alt="" draggable="false" />
</button>

<style>
  .tile {
    padding: 0;
    border: 0;
    background: none;
    display: inline-block;
    flex: none;
    line-height: 0;
    transition: transform 0.08s ease, filter 0.1s ease;
  }
  .tile img {
    width: 100%;
    height: 100%;
    object-fit: fill;
    display: block;
    -webkit-user-drag: none;
    filter: drop-shadow(0 1px 1.5px rgba(0, 0, 0, 0.28));
  }
  .tile.dim {
    opacity: 0.5;
  }
  .tile.selected img {
    filter: drop-shadow(0 6px 8px rgba(0, 0, 0, 0.45));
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

  /* holographic foil, clipped to the tile's own silhouette:
     - ::before: fine rainbow bands (multiply, so they show on the white face)
       drifting slowly, like foil catching coloured light;
     - ::after: a sharp white glint that sweeps across every few seconds.
     Shine is contrast: the tint darkens the face slightly so the glint can
     read as brighter than the tile. Each tile's glint has its own delay. */
  .tile.holo {
    position: relative;
  }
  .tile.holo::before,
  .tile.holo::after {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    -webkit-mask: var(--mask) center / 100% 100% no-repeat;
    mask: var(--mask) center / 100% 100% no-repeat;
  }
  .tile.holo::before {
    background: repeating-linear-gradient(
      115deg,
      #ff9fd8 0%,
      #ffd88a 4%,
      #9dffc4 8%,
      #8fdcff 12%,
      #c6a6ff 16%,
      #ff9fd8 20%
    );
    background-size: 400% 400%;
    mix-blend-mode: multiply;
    opacity: 0.42;
    /* the img's drop-shadow filter stacks it like a positioned element, so
       both layers need an explicit order above it */
    z-index: 1;
    animation: foil 6s ease-in-out infinite alternate;
  }
  .tile.holo::after {
    background: linear-gradient(
      115deg,
      transparent 34%,
      rgba(255, 255, 255, 0.7) 43%,
      #fff 48%,
      #fff 52%,
      rgba(255, 255, 255, 0.7) 57%,
      transparent 66%
    );
    background-size: 300% 100%;
    background-repeat: no-repeat;
    background-position: 150% 0;
    z-index: 2;
    /* overlay: the face flashes white but dark print stays readable */
    mix-blend-mode: overlay;
    animation: glint 4s var(--gd, 0s) ease-in-out infinite;
  }
  @keyframes foil {
    from { background-position: 0% 0%; }
    to { background-position: 100% 100%; }
  }
  /* idle off-tile, then one quick pass left to right */
  @keyframes glint {
    0%, 58% { background-position: 150% 0; }
    90%, 100% { background-position: -50% 0; }
  }
  @media (prefers-reduced-motion: reduce) {
    .tile.holo::before {
      animation: none;
      background-position: 50% 50%;
    }
    .tile.holo::after {
      animation: none;
      opacity: 0;
    }
  }
</style>
