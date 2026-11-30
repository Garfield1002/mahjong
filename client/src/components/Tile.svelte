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
  style="--mask:url({src});width:{size}px;height:{h}px;transform:rotate({rotate}deg) translateY({selected ? -10 : 0}px);"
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

  /* holographic sheen, clipped to the tile's own silhouette: a pastel rainbow
     tint (multiply, so it shows on the white face) drifts across, with a
     clear band in it that reads as a passing glint */
  .tile.holo {
    position: relative;
  }
  .tile.holo::after {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    -webkit-mask: var(--mask) center / 100% 100% no-repeat;
    mask: var(--mask) center / 100% 100% no-repeat;
    background: linear-gradient(
      120deg,
      #ffc2e8 0%,
      #ffe7b0 14%,
      #c4ffd9 28%,
      #fff 36%,
      #b8ecff 44%,
      #dcc4ff 58%,
      #ffc2e8 72%,
      #ffe7b0 86%,
      #c4ffd9 100%
    );
    background-size: 300% 300%;
    mix-blend-mode: multiply;
    opacity: 0.6;
    animation: holo 5s ease-in-out infinite alternate;
  }
  @keyframes holo {
    from {
      background-position: 0% 0%;
    }
    to {
      background-position: 100% 100%;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .tile.holo::after {
      animation: none;
      background-position: 50% 50%;
    }
  }
</style>
