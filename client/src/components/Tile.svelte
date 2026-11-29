<script lang="ts" context="module">
  // ---- illustration geometry (viewBox 0 0 100 140) ----
  type Dot = [number, number, number]; // cx, cy, r
  const PIN: Record<number, Dot[]> = {
    1: [[50, 70, 24]],
    2: [[50, 44, 12], [50, 96, 12]],
    3: [[30, 42, 11.5], [50, 70, 11.5], [70, 98, 11.5]],
    4: [[34, 46, 12], [66, 46, 12], [34, 94, 12], [66, 94, 12]],
    5: [[34, 46, 11.5], [66, 46, 11.5], [50, 70, 11.5], [34, 94, 11.5], [66, 94, 11.5]],
    6: [[34, 42, 11], [66, 42, 11], [34, 70, 11], [66, 70, 11], [34, 98, 11], [66, 98, 11]],
    7: [[32, 34, 9.5], [50, 30, 9.5], [68, 34, 9.5], [36, 74, 10], [64, 74, 10], [36, 102, 10], [64, 102, 10]],
    8: [[37, 34, 9.3], [63, 34, 9.3], [37, 58, 9.3], [63, 58, 9.3], [37, 84, 9.3], [63, 84, 9.3], [37, 110, 9.3], [63, 110, 9.3]],
    9: [[30, 42, 9.3], [50, 42, 9.3], [70, 42, 9.3], [30, 70, 9.3], [50, 70, 9.3], [70, 70, 9.3], [30, 98, 9.3], [50, 98, 9.3], [70, 98, 9.3]],
  };
  // bamboo stick centres; 1 is a bird (special-cased)
  type Pt = [number, number];
  const SOU: Record<number, Pt[]> = {
    2: [[50, 46], [50, 94]],
    3: [[50, 34], [37, 98], [63, 98]],
    4: [[37, 46], [63, 46], [37, 94], [63, 94]],
    5: [[37, 44], [63, 44], [50, 70], [37, 96], [63, 96]],
    6: [[36, 46], [50, 46], [64, 46], [36, 94], [50, 94], [64, 94]],
    7: [[50, 30], [34, 74], [50, 74], [66, 74], [34, 104], [50, 104], [66, 104]],
    8: [[34, 44], [50, 44], [66, 44], [34, 44], [31, 94], [44, 94], [57, 94], [70, 94]],
    9: [[31, 42], [50, 42], [69, 42], [31, 70], [50, 70], [69, 70], [31, 98], [50, 98], [69, 98]],
  };
  // 8-sou: two rows of 4 (override the dup above cleanly)
  SOU[8] = [
    [31, 44], [44, 44], [57, 44], [70, 44],
    [31, 94], [44, 94], [57, 94], [70, 94],
  ];
</script>

<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { face } from '../lib/tiles';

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
  $: h = size * 1.4;

  $: suit = kind < 9 ? 'm' : kind < 18 ? 'p' : kind < 27 ? 's' : 'z';
  $: rank = (kind % 9) + 1;
  $: stickW = rank >= 8 ? 10 : 13; // bamboo gets thinner when 4-across
</script>

<button
  class="tile"
  class:dim
  class:selected
  class:clickable
  style="width:{size}px;height:{h}px;transform:rotate({rotate}deg) translateY({selected ? -10 : 0}px);"
  disabled={!clickable}
  on:click={() => dispatch('click')}
  aria-label={back ? 'hidden tile' : f.main + f.sub}
>
  <svg viewBox="0 0 100 140" width="100%" height="100%" aria-hidden="true">
    <rect x="3" y="6" width="94" height="130" rx="14" fill="#00000022" />
    {#if back}
      <rect x="2" y="2" width="96" height="128" rx="14" fill="var(--back)" stroke="var(--back-2)" stroke-width="3" />
      <rect x="16" y="16" width="68" height="100" rx="9" fill="none" stroke="#ffffff33" stroke-width="3" />
      <circle cx="50" cy="66" r="12" fill="#ffffff2e" />
    {:else}
      <rect x="2" y="2" width="96" height="128" rx="14" fill="var(--tile)" stroke="var(--tile-edge)" stroke-width="2.5" />

      {#if suit === 'm'}
        <!-- man: black rank numeral + red 萬 -->
        <text x="50" y="64" text-anchor="middle" font-size="64" font-weight="800" fill="#1b1b1b"
          font-family="ui-sans-serif,system-ui,sans-serif">{rank}</text>
        <text x="50" y="114" text-anchor="middle" font-size="38" font-weight="800" fill="#b4232b"
          font-family="'Hiragino Kaku Gothic ProN','Yu Gothic',Meiryo,serif">萬</text>

      {:else if suit === 'p'}
        <!-- pin: saturated blue donuts with outline + colour accents -->
        <text x="14" y="25" font-size="23" font-weight="800" fill="#7d8a84"
          font-family="ui-sans-serif,system-ui,sans-serif">{rank}</text>
        {#each PIN[rank] ?? [] as [cx, cy, r], i}
          {@const isAka = red && rank === 5 && i === (PIN[5]?.length ?? 0) - 1}
          {@const mid = rank >= 2 && i === Math.floor((PIN[rank]?.length ?? 1) / 2)}
          {@const col = rank === 1 ? '#13448f' : isAka ? '#e02a2a' : (rank === 5 && mid) ? '#1f8f4a' : '#13448f'}
          <circle cx={cx} cy={cy} r={r} fill={col} stroke="#0b2d63" stroke-width="1.5" />
          <circle cx={cx} cy={cy} r={r * 0.54} fill="var(--tile)" />
          <circle cx={cx} cy={cy} r={r * 0.24} fill={col} />
          {#if rank === 1}
            <circle cx={cx} cy={cy} r={r * 0.78} fill="none" stroke="#1f8f4a" stroke-width={r * 0.14} />
            <circle cx={cx} cy={cy} r={r * 0.4} fill="none" stroke="#e02a2a" stroke-width={r * 0.12} />
          {/if}
        {/each}

      {:else if suit === 's'}
        <!-- sou: bold saturated bamboo (1 = bird) -->
        <text x="14" y="25" font-size="23" font-weight="800" fill="#7d8a84"
          font-family="ui-sans-serif,system-ui,sans-serif">{rank}</text>
        {#if rank === 1}
          <!-- stylised bird -->
          <ellipse cx="53" cy="80" rx="21" ry="27" fill="#167a37" stroke="#0c5325" stroke-width="2" />
          <circle cx="44" cy="46" r="14" fill="#167a37" stroke="#0c5325" stroke-width="2" />
          <path d="M33 44 L18 39 L33 53 Z" fill="#e0a52a" stroke="#9c7314" stroke-width="1.2" />
          <circle cx="42" cy="43" r="3.2" fill="#141c17" />
          <path d="M60 66 Q86 58 83 94 Q70 80 60 88 Z" fill="#23a356" stroke="#0c5325" stroke-width="1.5" />
          <path d="M48 106 l-5 15 M58 106 l5 15" stroke="#c0272d" stroke-width="4.5" stroke-linecap="round" />
        {:else}
          {#each SOU[rank] ?? [] as [cx, cy], i}
            {@const isAka = red && rank === 5 && i === 2}
            {@const red7 = rank === 7 && i === 0}
            {@const col = red7 || isAka ? '#c0272d' : '#167a37'}
            {@const edge = red7 || isAka ? '#7d1519' : '#0c5325'}
            <rect x={cx - stickW / 2} y={cy - 17} width={stickW} height="34" rx={stickW / 2} fill={col} stroke={edge} stroke-width="1.4" />
            <rect x={cx - stickW / 2 + 1.5} y={cy - 2.5} width={stickW - 3} height="5" rx="1" fill="#eaf5ec" opacity="0.9" />
            <rect x={cx - stickW / 2 + 1.5} y={cy - 12} width={stickW - 3} height="3" rx="1" fill="#eaf5ec" opacity="0.6" />
            <rect x={cx - stickW / 2 + 1.5} y={cy + 9} width={stickW - 3} height="3" rx="1" fill="#eaf5ec" opacity="0.6" />
          {/each}
        {/if}

      {:else if kind === 31}
        <!-- haku (white dragon): blue frame -->
        <rect x="24" y="30" width="52" height="80" rx="8" fill="none" stroke="#2a6fb0" stroke-width="5" />
        <rect x="31" y="37" width="38" height="66" rx="5" fill="none" stroke="#2a6fb0" stroke-width="2" />
      {:else if kind === 32 || kind === 33}
        <!-- hatsu (green) / chun (red): coloured character in a matching frame -->
        {@const dc = kind === 32 ? '#1f8a4c' : '#c23b2e'}
        <rect x="18" y="22" width="64" height="96" rx="9" fill="none" stroke={dc} stroke-width="2.5" opacity="0.55" />
        <text x="50" y="92" text-anchor="middle" font-size="70" font-weight="700" fill={dc}
          font-family="'Hiragino Kaku Gothic ProN','Yu Gothic',Meiryo,serif">{f.main}</text>
      {:else}
        <!-- winds -->
        <text x="50" y="90" text-anchor="middle" font-size="72" font-weight="700" fill={f.color}
          font-family="'Hiragino Kaku Gothic ProN','Yu Gothic',Meiryo,serif">{f.main}</text>
      {/if}

      {#if red && suit === 'm'}
        <circle cx="84" cy="18" r="8" fill="#e53935" />
      {/if}
    {/if}
  </svg>
</button>

<style>
  .tile {
    padding: 0;
    border: 0;
    background: none;
    display: inline-block;
    flex: none;
    line-height: 0;
    filter: drop-shadow(0 2px 3px var(--tile-shadow));
    transition: transform 0.08s ease, filter 0.1s ease;
  }
  .tile.dim {
    opacity: 0.5;
  }
  .tile.selected {
    filter: drop-shadow(0 6px 8px rgba(0, 0, 0, 0.4));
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
</style>
