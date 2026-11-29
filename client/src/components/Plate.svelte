<script lang="ts">
  import Tile from './Tile.svelte';
  import { windKanji } from '../lib/tiles';
  import type { SeatView } from '@mahjong/engine';

  export let s: SeatView;
  export let windKind: number;
  export let dealer = false;
  export let isTurn = false;
  export let you = false;
  export let compact = false;
</script>

<div class="plate" class:turn={isTurn} class:you class:compact>
  <span class="wind" class:dealer>{windKanji(windKind)}</span>
  <div class="who">
    <div class="name">
      {s.name}
      {#if s.riichi}<span class="stick" title="riichi"></span>{/if}
    </div>
    <div class="score">{s.score.toLocaleString()}</div>
  </div>
  {#if !you}
    <div class="count">
      <Tile back kind={0} size={15} />
      <span>{s.handCount}</span>
    </div>
  {/if}
</div>

<style>
  .plate {
    display: flex;
    align-items: center;
    gap: 8px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 5px 10px 5px 5px;
    box-shadow: 0 2px 8px #0003;
    transition: box-shadow 0.2s ease, border-color 0.2s ease;
  }
  .plate.turn {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px var(--accent), 0 0 18px #35c08a55;
  }
  .plate.compact {
    flex-direction: column;
    gap: 3px;
    padding: 6px 5px;
    width: 52px;
    text-align: center;
  }
  .plate.compact .who {
    align-items: center;
  }
  .plate.compact .name {
    max-width: 48px;
    font-size: 12px;
    justify-content: center;
  }
  .wind {
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 8px;
    background: var(--panel-2);
    font-weight: 700;
    font-size: 15px;
    font-family: 'Hiragino Kaku Gothic ProN', 'Yu Gothic', Meiryo, serif;
    flex: none;
  }
  .wind.dealer {
    background: var(--warn);
    color: #241a05;
  }
  .who {
    display: flex;
    flex-direction: column;
    line-height: 1.15;
    min-width: 0;
  }
  .name {
    font-weight: 600;
    font-size: 14px;
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: 92px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .score {
    font-size: 12px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    font-weight: 700;
  }
  .count {
    display: flex;
    align-items: center;
    gap: 3px;
    margin-left: 2px;
    color: var(--muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .stick {
    width: 18px;
    height: 4px;
    border-radius: 2px;
    background: #fff;
    position: relative;
    box-shadow: 0 0 0 1px #0004;
    flex: none;
  }
  .stick::after {
    content: '';
    position: absolute;
    inset: 0;
    margin: auto;
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: #e53935;
  }
</style>
