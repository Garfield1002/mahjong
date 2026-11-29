<script lang="ts">
  import Tile from './Tile.svelte';
  import { windKanji } from '../lib/tiles';
  import { uiScale } from '../lib/ui';
  import type { SeatView } from '@mahjong/engine';

  export let s: SeatView;
  export let windKind: number;
  export let dealer = false;
  export let isTurn = false;
  export let you = false;
  export let compact = false;
  export let tone = 'var(--line)';
</script>

<div class="plate" class:turn={isTurn} class:you class:compact class:riichi={s.riichi} style="--tone:{tone}">
  <span class="wind" class:dealer>{windKanji(windKind)}</span>
  <div class="who">
    <div class="name">{s.name}</div>
    <div class="score">{s.score.toLocaleString()}</div>
  </div>
  {#if !you}
    <div class="count">
      <Tile back kind={0} size={Math.round(15 * $uiScale)} />
      <span>{s.handCount}</span>
    </div>
  {/if}
  {#if s.riichi}<span class="riichi-badge">RIICHI</span>{/if}
</div>

<style>
  .plate {
    display: flex;
    align-items: center;
    gap: 8px;
    /* raised card that reads as a surface in BOTH themes (dark cards used to
       vanish into the felt, leaving opponents looking like loose text) */
    background: var(--panel-2);
    border: 1px solid color-mix(in srgb, var(--text) 12%, transparent);
    border-radius: 12px;
    padding: 5px 10px 5px 5px;
    box-shadow: 0 2px 10px #0004;
    transition: box-shadow 0.2s ease, border-color 0.2s ease;
  }
  .plate.turn {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px var(--accent), 0 0 18px #35c08a55;
  }
  .plate.riichi {
    border-color: #e5484d;
    box-shadow: 0 0 0 2px #e5484d, 0 0 18px #e5484d66;
  }
  .riichi-badge {
    background: #e5484d;
    color: #fff;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.5px;
    padding: 2px 6px;
    border-radius: 6px;
    white-space: nowrap;
  }
  .plate.compact .riichi-badge {
    padding: 1px 5px;
    font-size: 9px;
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
  /* self bar: a justified ledger line — name left, score at the far edge */
  .plate.you {
    width: 100%;
    padding: 9px 16px 9px 9px;
    gap: 12px;
  }
  .plate.you .who {
    flex: 1;
    flex-direction: row;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .plate.you .name {
    font-size: 16px;
    max-width: none;
  }
  .plate.you .score {
    font-size: 20px;
    color: var(--text);
    letter-spacing: 0.5px;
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
    box-shadow: inset 0 0 0 2px var(--tone);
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
</style>
