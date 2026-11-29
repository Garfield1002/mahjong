<script lang="ts">
  import Plate from './Plate.svelte';
  import Pond from './Pond.svelte';
  import MeldRow from './MeldRow.svelte';
  import HandBar from './HandBar.svelte';
  import Tile from './Tile.svelte';
  import { windName } from '../lib/tiles';
  import { uiScale } from '../lib/ui';
  import type { PlayerView, Action } from '@mahjong/shared';

  export let view: PlayerView;
  export let onAct: (a: Action) => void = () => {};
  export let onNext: () => void = () => {};
  export let onNewGame: () => void = () => location.reload();

  $: z = (n: number) => Math.round(n * $uiScale);
  // per-seat colour so each pond reads as belonging to its player
  const TONES = { you: '#3f9e78', right: '#5b86b5', top: '#b9933f', left: '#9166b5' };

  $: you = view.you;
  $: right = (you + 1) % 4;
  $: top = (you + 2) % 4;
  $: left = (you + 3) % 4;
  // These MUST be reactive ($:), not plain consts: the template calls them with
  // a seat index, and Svelte only tracks the index as a dependency — it can't see
  // that the function body reads `view`. As consts they'd never re-run when a new
  // view arrives, so ponds/plates/turn-highlight would freeze until a reload.
  $: windKind = (seat: number) => 27 + ((seat - view.dealer + 4) % 4);
  $: isTurn = (seat: number) => view.phase === 'playing' && view.turn === seat;
  $: seatOf = (i: number) => view.seats[i];
  // only draw the pond's frame once a seat has something in it, so the opening
  // board isn't a ring of empty outlined pills
  $: hasPond = (i: number) => seatOf(i).discards.length > 0 || seatOf(i).melds.length > 0;
</script>

<div class="wrap">
  <div class="board">
    <!-- edge nameplates -->
    <div class="edge n"><Plate s={seatOf(top)} windKind={windKind(top)} dealer={top === view.dealer} isTurn={isTurn(top)} tone={TONES.top} compact /></div>
    <div class="edge w"><Plate s={seatOf(left)} windKind={windKind(left)} dealer={left === view.dealer} isTurn={isTurn(left)} tone={TONES.left} compact /></div>
    <div class="edge e"><Plate s={seatOf(right)} windKind={windKind(right)} dealer={right === view.dealer} isTurn={isTurn(right)} tone={TONES.right} compact /></div>

    <!-- center pond square -->
    <div class="square">
      <div class="pt pondcell" class:filled={hasPond(top)} style="--tone:{TONES.top}"><MeldRow melds={seatOf(top).melds} owner={top} size={z(18)} /><Pond discards={seatOf(top).discards} size={z(20)} perRow={6} /></div>
      <div class="pl pondcell" class:filled={hasPond(left)} style="--tone:{TONES.left}"><MeldRow melds={seatOf(left).melds} owner={left} size={z(15)} /><Pond discards={seatOf(left).discards} size={z(16)} perRow={3} /></div>

      <div class="info">
        <div class="round">{windName(view.roundWind)} {view.kyoku}</div>
        <div class="dora">
          {#each view.doraIndicators as ind (ind)}<Tile kind={ind} size={z(24)} />{/each}
        </div>
        <div class="wall"><b>{view.wallRemaining}</b><span>left</span></div>
        {#if view.honba > 0 || view.riichiSticks > 0}
          <div class="meta">
            {#if view.honba > 0}<span>{view.honba}<small>本</small></span>{/if}
            {#if view.riichiSticks > 0}<span>{view.riichiSticks}<small>供</small></span>{/if}
          </div>
        {/if}
      </div>

      <div class="pr pondcell" class:filled={hasPond(right)} style="--tone:{TONES.right}"><MeldRow melds={seatOf(right).melds} owner={right} size={z(15)} /><Pond discards={seatOf(right).discards} size={z(16)} perRow={3} /></div>
      <div class="pb pondcell" class:filled={hasPond(you)} style="--tone:{TONES.you}"><Pond discards={seatOf(you).discards} size={z(20)} perRow={6} /><MeldRow melds={seatOf(you).melds} owner={you} size={z(18)} /></div>
    </div>
  </div>

  <div class="selfbar">
    <Plate s={seatOf(you)} windKind={windKind(you)} dealer={you === view.dealer} isTurn={isTurn(you)} you />
  </div>

  <HandBar {view} {onAct} />

  {#if view.phase !== 'playing' && (view.lastResult || view.standings)}
    <div class="overlay">
      <div class="panel">
        {#if view.standings}
          <h2>Final standings</h2>
          <table class="standings">
            {#each view.standings as st}
              <tr>
                <td class="pl">{st.placement}</td>
                <td class="nm">{seatOf(st.seat).name}</td>
                <td class="sc">{st.score.toLocaleString()}</td>
                <td class="fp" class:neg={st.finalPoints < 0}>{st.finalPoints > 0 ? '+' : ''}{st.finalPoints}</td>
              </tr>
            {/each}
          </table>
          <button class="btn primary next" on:click={onNewGame}>New game</button>
        {:else if view.lastResult}
          {@const r = view.lastResult}
          <h2>{r.type === 'win' ? 'Win' : r.type === 'draw' ? 'Exhaustive draw' : 'Abortive draw'}</h2>
          {#each r.wins as w}
            <div class="win">
              <div class="who">{seatOf(w.seat).name} · {w.tsumo ? 'tsumo' : 'ron'}</div>
              <div class="score-line">
                {#if w.score.limit}{w.score.han} han · {w.score.limit}{:else}{w.score.han} han / {w.score.fu} fu{/if} · {w.score.points.toLocaleString()}
              </div>
              <div class="yaku">{#each w.score.yaku as y}<span class="chip">{y.name} {y.han}</span>{/each}</div>
            </div>
          {/each}
          {#if r.type === 'draw'}
            <div class="tenpai">tenpai: {(r.tenpai ?? []).map((s) => seatOf(s).name).join(', ') || 'none'}</div>
          {/if}
          <button class="btn primary next" on:click={onNext}>Next hand ▸</button>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .wrap {
    display: flex;
    flex-direction: column;
    justify-content: center;
    height: 100%;
    max-width: 560px;
    margin: 0 auto;
  }
  @media (min-width: 760px) {
    .wrap {
      max-width: 760px;
    }
  }
  @media (min-width: 1000px) {
    .wrap {
      max-width: 920px;
    }
  }
  .board {
    position: relative;
    flex: 1 1 auto;
    max-height: 720px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 12px 10px;
    margin: 10px;
    background: radial-gradient(118% 92% at 50% 34%, var(--felt-core), var(--felt-edge) 80%);
    border-radius: 22px;
    border: 1px solid #ffffff12;
    box-shadow: inset 0 0 90px #00000055, inset 0 2px 0 #ffffff12, 0 12px 34px #0007;
    min-height: 0;
    overflow: hidden;
  }
  .edge {
    position: absolute;
    z-index: 2;
  }
  .edge.n { top: 12px; left: 50%; transform: translateX(-50%); }
  .edge.s { bottom: 12px; left: 50%; transform: translateX(-50%); }
  .edge.w { left: 8px; top: 50%; transform: translateY(-50%); }
  .edge.e { right: 8px; top: 50%; transform: translateY(-50%); }

  .square {
    width: min(344px, calc(100% - 150px));
    height: min(calc(100% - 196px), 460px);
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    grid-template-rows: 1fr auto 1fr;
    grid-template-areas:
      '.  pt .'
      'pl info pr'
      '.  pb .';
    gap: 4px;
    place-items: center;
  }
  @media (min-width: 760px) {
    .board {
      max-height: 880px;
    }
    .square {
      width: min(560px, calc(100% - 170px));
      height: min(calc(100% - 200px), 700px);
    }
  }
  @media (min-width: 1000px) {
    .square {
      width: min(680px, calc(100% - 210px));
      height: min(calc(100% - 210px), 820px);
    }
  }
  .pt { grid-area: pt; align-self: start; }
  .pb { grid-area: pb; align-self: end; display: flex; flex-direction: column; gap: 4px; }
  .pl { grid-area: pl; justify-self: end; }
  .pr { grid-area: pr; justify-self: start; }
  .pt, .pl, .pr {
    display: flex;
    flex-direction: column;
    gap: 4px;
    align-items: center;
  }
  .pt, .pl, .pr, .pb {
    min-width: 0;
    max-width: 100%;
  }
  .pondcell {
    border: 1px solid transparent;
    border-radius: 11px;
    padding: 4px 5px;
    min-width: 0;
    max-width: 100%;
  }
  /* frame only appears once the seat has discards/melds — no empty pills */
  .pondcell.filled {
    border-color: color-mix(in srgb, var(--tone) 50%, transparent);
    background: color-mix(in srgb, var(--tone) 11%, transparent);
    box-shadow: inset 0 1px 0 #ffffff0d;
  }

  .info {
    grid-area: info;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    min-width: 80px;
    max-width: 108px;
    /* dark glass medallion, legible in both themes */
    color: #f0f4f1;
    background: linear-gradient(180deg, #0e221cd0, #081512a8);
    border: 1px solid #ffffff22;
    border-radius: 15px;
    padding: 9px 11px;
    box-shadow: 0 8px 20px #0007, inset 0 1px 0 #ffffff16;
  }
  .round {
    font-size: 15px;
    font-weight: 800;
    letter-spacing: 0.3px;
    white-space: nowrap;
  }
  .dora {
    display: flex;
    gap: 3px;
    align-items: center;
  }
  .wall {
    display: flex;
    align-items: baseline;
    gap: 3px;
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: #ffffff90;
  }
  .wall b {
    font-size: 16px;
    font-weight: 800;
    color: #fff;
    letter-spacing: 0;
    font-variant-numeric: tabular-nums;
  }
  .meta {
    display: flex;
    gap: 8px;
    font-size: 12px;
    font-weight: 700;
    color: #ffffffc0;
    font-variant-numeric: tabular-nums;
  }
  .meta small {
    font-size: 9px;
    opacity: 0.7;
    margin-left: 1px;
  }

  .selfbar {
    display: flex;
    justify-content: center;
    padding: 0 10px;
  }
  .selfbar :global(.plate) {
    width: 100%;
  }

  .overlay {
    position: fixed;
    inset: 0;
    background: #000000f2;
    display: grid;
    place-items: center;
    padding: 20px;
    z-index: 20;
  }
  .panel {
    background: linear-gradient(180deg, color-mix(in srgb, var(--panel) 82%, #fff 4%), var(--panel));
    border: 1px solid #ffffff1f;
    border-radius: 20px;
    padding: 22px 24px;
    min-width: 284px;
    max-width: 440px;
    box-shadow: 0 28px 70px #000b, inset 0 1px 0 #ffffff14;
  }
  .panel h2 {
    margin: 0 0 14px;
    font-size: 15px;
    font-weight: 800;
    letter-spacing: 2px;
    text-transform: uppercase;
    color: var(--gold);
  }
  .standings { width: 100%; border-collapse: collapse; }
  .standings td { padding: 7px 6px; border-top: 1px solid var(--line); }
  .standings .pl { color: var(--muted); width: 24px; }
  .standings .sc { text-align: right; font-variant-numeric: tabular-nums; }
  .standings .fp { text-align: right; font-weight: 700; color: var(--accent); width: 56px; }
  .standings .fp.neg { color: var(--bad); }
  .win { margin: 6px 0 12px; }
  .who { font-weight: 800; font-size: 18px; }
  .score-line { color: var(--text); margin: 4px 0 8px; font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .yaku { display: flex; gap: 5px; flex-wrap: wrap; }
  .yaku .chip {
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 999px;
    padding: 2px 9px;
    font-size: 12px;
    color: var(--text);
    font-variant-numeric: tabular-nums;
  }
  .tenpai { color: var(--muted); margin-top: 8px; }
  .next { width: 100%; margin-top: 16px; padding: 12px; }
</style>
