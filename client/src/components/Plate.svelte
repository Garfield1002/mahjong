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
      <Tile back kind={0} size={Math.round(14 * $uiScale)} />
      <span>{s.handCount}</span>
    </div>
  {/if}
  {#if s.riichi}<span class="rbar">リーチ</span>{/if}
</div>

<style>
  .plate {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    background: linear-gradient(180deg, color-mix(in srgb, var(--panel-2) 84%, #fff 16%), var(--panel));
    border: 1px solid #ffffff18;
    border-radius: 13px;
    padding: 7px 13px 7px 7px;
    box-shadow: 0 4px 14px #0006, inset 0 1px 0 #ffffff14;
  }
  .plate.turn {
    border-color: transparent;
    box-shadow: 0 0 0 2px var(--accent), 0 0 22px color-mix(in srgb, var(--accent) 45%, transparent),
      inset 0 1px 0 #ffffff14;
  }
  .plate.riichi {
    border-color: transparent;
    box-shadow: 0 0 0 2px #e5484d, 0 0 20px #e5484d55, inset 0 1px 0 #ffffff14;
  }
  .rbar {
    position: absolute;
    left: 50%;
    bottom: -9px;
    transform: translateX(-50%);
    background: linear-gradient(180deg, #ef5a5f, #d33b40);
    color: #fff;
    font-size: 9px;
    font-weight: 800;
    letter-spacing: 1px;
    padding: 2px 8px;
    border-radius: 6px;
    box-shadow: 0 2px 6px #0006;
    white-space: nowrap;
  }

  /* ---- fixed-size opponent plate: never reflows with name / riichi ---- */
  .plate.compact {
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    padding: 6px 3px;
    width: 62px;
    height: 74px;
    text-align: center;
  }
  .plate.compact .who {
    align-items: center;
    width: 100%;
  }
  .plate.compact .name {
    max-width: 56px;
    font-size: 12px;
  }
  .plate.compact .wind {
    width: 25px;
    height: 25px;
    font-size: 14px;
  }
  .plate.compact .score {
    font-size: 11px;
  }

  .wind {
    display: inline-grid;
    place-items: center;
    width: 27px;
    height: 27px;
    flex: none;
    border-radius: 8px;
    background: radial-gradient(120% 120% at 50% 20%, #33443d, #1d2a25);
    box-shadow: inset 0 0 0 1.5px var(--tone), inset 0 1px 0 #ffffff1a;
    font-weight: 700;
    font-size: 15px;
    font-family: 'Hiragino Kaku Gothic ProN', 'Yu Gothic', Meiryo, serif;
  }
  .wind.dealer {
    background: linear-gradient(180deg, #f4cf74, #d7a73f);
    color: #241a05;
    box-shadow: inset 0 0 0 1.5px #b98a2e, inset 0 1px 0 #ffffff66;
  }
  .who {
    display: flex;
    flex-direction: column;
    line-height: 1.12;
    min-width: 0;
  }
  .name {
    font-weight: 700;
    font-size: 14px;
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
    letter-spacing: 0.2px;
  }
  .count {
    display: flex;
    align-items: center;
    gap: 3px;
    color: var(--muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
  }

  /* ---- self bar: compact ledger line, name left, score right ---- */
  .plate.you {
    width: 100%;
    padding: 8px 16px 8px 8px;
    gap: 11px;
  }
  .plate.you .who {
    flex: 1;
    flex-direction: row;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .plate.you .name {
    font-size: 15px;
    max-width: 60%;
  }
  .plate.you .score {
    font-size: 19px;
    color: var(--text);
    letter-spacing: 0.4px;
  }
</style>
