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
        <!-- man: big rank + 萬 character -->
        <text x="50" y="62" text-anchor="middle" font-size="60" font-weight="800" fill={f.color}
          font-family="ui-sans-serif,system-ui,sans-serif">{rank}</text>
        <text x="50" y="112" text-anchor="middle" font-size="36" font-weight="700" fill={f.color}
          font-family="'Hiragino Kaku Gothic ProN','Yu Gothic',Meiryo,serif">萬</text>

      {:else if suit === 'p'}
        <!-- pin: circles -->
        <text x="15" y="24" font-size="22" font-weight="800" fill="#9aa6a0"
          font-family="ui-sans-serif,system-ui,sans-serif">{rank}</text>
        {#each PIN[rank] ?? [] as [cx, cy, r], i}
          {@const isAka = red && rank === 5 && i === (PIN[5]?.length ?? 0) - 1}
          {@const col = rank === 1 ? '#c23b2e' : isAka ? '#e53935' : i % 3 === 1 && rank >= 4 ? '#1f8a4c' : '#2a6fb0'}
          <circle cx={cx} cy={cy} r={r} fill={col} />
          <circle cx={cx} cy={cy} r={r * 0.6} fill="var(--tile)" />
          <circle cx={cx} cy={cy} r={r * 0.3} fill={col} />
          {#if rank === 1}
            <circle cx={cx} cy={cy} r={r * 0.82} fill="none" stroke="#1f8a4c" stroke-width="3.5" />
            <circle cx={cx} cy={cy} r={r * 0.45} fill="none" stroke="#e0b04a" stroke-width="3" />
          {/if}
        {/each}

      {:else if suit === 's'}
        <!-- sou: bamboo (1 = bird) -->
        <text x="15" y="24" font-size="22" font-weight="800" fill="#9aa6a0"
          font-family="ui-sans-serif,system-ui,sans-serif">{rank}</text>
        {#if rank === 1}
          <!-- stylised bird -->
          <ellipse cx="52" cy="78" rx="20" ry="26" fill="#1f8a4c" />
          <circle cx="44" cy="46" r="13" fill="#1f8a4c" />
          <path d="M33 44 L20 40 L33 52 Z" fill="#e0a52a" />
          <circle cx="42" cy="43" r="3" fill="#1b241f" />
          <path d="M60 66 Q84 60 82 92 Q70 80 60 86 Z" fill="#2aa45a" />
          <path d="M48 104 l-5 14 M58 104 l5 14" stroke="#c23b2e" stroke-width="4" stroke-linecap="round" />
        {:else}
          {#each SOU[rank] ?? [] as [cx, cy], i}
            {@const isAka = red && rank === 5 && i === 2}
            {@const col = rank === 7 && i === 0 ? '#c23b2e' : isAka ? '#e53935' : '#1f8a4c'}
            <rect x={cx - stickW / 2} y={cy - 17} width={stickW} height="34" rx={stickW / 2} fill={col} />
            <rect x={cx - stickW / 2} y={cy - 3} width={stickW} height="6" fill="var(--tile)" opacity="0.85" />
            <rect x={cx - stickW / 2} y={cy - 13} width={stickW} height="3.5" fill="var(--tile)" opacity="0.6" />
            <rect x={cx - stickW / 2} y={cy + 9} width={stickW} height="3.5" fill="var(--tile)" opacity="0.6" />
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
