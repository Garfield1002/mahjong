<script lang="ts">
  import Pond from './Pond.svelte';
  import MeldRow from './MeldRow.svelte';
  import HandBar from './HandBar.svelte';
  import Tile from './Tile.svelte';
  import { windName, windKanji } from '../lib/tiles';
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
    <!-- discards around a central scoreboard hub -->
    <div class="square">
      <div class="pt pondcell" class:filled={hasPond(top)} style="--tone:{TONES.top}"><MeldRow melds={seatOf(top).melds} owner={top} size={z(18)} /><Pond discards={seatOf(top).discards} size={z(20)} perRow={6} /></div>
      <div class="pl pondcell" class:filled={hasPond(left)} style="--tone:{TONES.left}"><MeldRow melds={seatOf(left).melds} owner={left} size={z(15)} /><Pond discards={seatOf(left).discards} size={z(16)} perRow={3} /></div>

      <div class="hub">
        <div class="pseat t" class:turn={isTurn(top)} class:riichi={seatOf(top).riichi} style="--tone:{TONES.top}">
          <span class="w" class:dealer={top === view.dealer}>{windKanji(windKind(top))}</span>
          <span class="n">{seatOf(top).name}</span>
          <span class="s">{seatOf(top).score.toLocaleString()}</span>
        </div>
        <div class="hmid">
          <div class="pside">
            <div class="pseat l" class:turn={isTurn(left)} class:riichi={seatOf(left).riichi} style="--tone:{TONES.left}">
              <span class="w" class:dealer={left === view.dealer}>{windKanji(windKind(left))}</span>
              <span class="n">{seatOf(left).name}</span>
              <span class="s">{seatOf(left).score.toLocaleString()}</span>
            </div>
          </div>
          <div class="core">
            <div class="round">{windName(view.roundWind)} {view.kyoku}</div>
            <div class="dora">
              {#each view.doraIndicators as ind (ind)}<Tile kind={ind} size={z(26)} />{/each}
            </div>
            <div class="wall"><b>{view.wallRemaining}</b><span>left</span></div>
            {#if view.honba > 0 || view.riichiSticks > 0}
              <div class="meta">
                {#if view.honba > 0}<span>{view.honba}<small>本</small></span>{/if}
                {#if view.riichiSticks > 0}<span>{view.riichiSticks}<small>供</small></span>{/if}
              </div>
            {/if}
          </div>
          <div class="pside">
            <div class="pseat r" class:turn={isTurn(right)} class:riichi={seatOf(right).riichi} style="--tone:{TONES.right}">
              <span class="w" class:dealer={right === view.dealer}>{windKanji(windKind(right))}</span>
              <span class="n">{seatOf(right).name}</span>
              <span class="s">{seatOf(right).score.toLocaleString()}</span>
            </div>
          </div>
        </div>
        <div class="pseat b" class:turn={isTurn(you)} class:riichi={seatOf(you).riichi} style="--tone:{TONES.you}">
          <span class="w" class:dealer={you === view.dealer}>{windKanji(windKind(you))}</span>
          <span class="n">{seatOf(you).name}</span>
          <span class="s">{seatOf(you).score.toLocaleString()}</span>
        </div>
      </div>

      <div class="pr pondcell" class:filled={hasPond(right)} style="--tone:{TONES.right}"><MeldRow melds={seatOf(right).melds} owner={right} size={z(15)} /><Pond discards={seatOf(right).discards} size={z(16)} perRow={3} /></div>
      <div class="pb pondcell" class:filled={hasPond(you)} style="--tone:{TONES.you}"><Pond discards={seatOf(you).discards} size={z(20)} perRow={6} /><MeldRow melds={seatOf(you).melds} owner={you} size={z(18)} /></div>
    </div>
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
              {#if w.concealed}
                <div class="winhand">
                  {#each w.melds ?? [] as m}<span class="wmeld"><MeldRow melds={[m]} owner={w.seat} size={20} /></span>{/each}
                  {#each w.concealed as t}<Tile kind={t.kind} red={t.red} size={22} />{/each}
                  <span class="wtile"><Tile kind={w.winTile.kind} red={w.winTile.red} size={22} /></span>
                </div>
              {/if}
              <div class="score-line">
                {#if w.score.limit}{w.score.han} han · {w.score.limit}{:else}{w.score.han} han / {w.score.fu} fu{/if} · <b>{w.score.points.toLocaleString()}</b>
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
    flex: 0 0 auto;
    align-self: center;
    width: min(100%, 440px, 58vh);
    aspect-ratio: 1 / 1;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 10px;
    margin: 8px auto 4px;
    background:
      radial-gradient(135% 100% at 50% 30%, #ffffff0c, transparent 45%),
      radial-gradient(120% 95% at 50% 36%, var(--felt-core), var(--felt-edge) 78%);
    border-radius: 24px;
    /* felt sits in a well: deep edge vignette + a thin dark rail, no hairline div border */
    box-shadow: inset 0 0 70px #0006, inset 0 0 160px #00000055, inset 0 0 0 1px #0007,
      0 14px 40px #0008;
    min-height: 0;
    overflow: hidden;
  }
  /* faint fabric grain so the surface reads as felt, not a flat gradient */
  .board::before {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    opacity: 0.05;
    mix-blend-mode: overlay;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='180' height='180' filter='url(%23n)'/%3E%3C/svg%3E");
  }
  .square {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    grid-template-rows: 1fr auto 1fr;
    grid-template-areas:
      '.  pt .'
      'pl hub pr'
      '.  pb .';
    gap: 4px;
    place-items: center;
  }
  @media (min-width: 760px) {
    .board {
      width: min(100%, 560px, 66vh);
    }
  }
  @media (min-width: 1000px) {
    .board {
      width: min(100%, 680px, 72vh);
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

  /* ---- central scoreboard hub: four players oriented toward their seats ---- */
  .hub {
    grid-area: hub;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
    width: 188px;
    color: #f0f4f1;
    background: linear-gradient(180deg, #16302a97, #0a1915b0);
    border: 1px solid #ffffff1c;
    border-radius: 16px;
    padding: 6px;
    box-shadow: 0 10px 26px #0008, inset 0 1px 0 #ffffff14;
  }
  .hmid {
    display: flex;
    align-items: stretch;
    justify-content: space-between;
    gap: 4px;
    min-height: 92px;
  }
  /* narrow flow columns; the rotated block is centred inside and taken out of flow */
  .pside {
    position: relative;
    width: 26px;
    flex: none;
  }
  .pseat {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border-radius: 9px;
    padding: 4px 7px;
    background: #ffffff0a;
    white-space: nowrap;
  }
  .pseat.t,
  .pseat.b {
    justify-content: center;
  }
  .pseat.t {
    transform: rotate(180deg);
  }
  .pseat.l,
  .pseat.r {
    position: absolute;
    top: 50%;
    left: 50%;
  }
  .pseat.l {
    transform: translate(-50%, -50%) rotate(90deg);
  }
  .pseat.r {
    transform: translate(-50%, -50%) rotate(-90deg);
  }
  .pseat .w {
    display: inline-grid;
    place-items: center;
    width: 21px;
    height: 21px;
    flex: none;
    border-radius: 6px;
    background: radial-gradient(120% 120% at 50% 20%, #33443d, #1d2a25);
    box-shadow: inset 0 0 0 1.5px var(--tone);
    font: 700 13px/1 'Hiragino Kaku Gothic ProN', 'Yu Gothic', Meiryo, serif;
  }
  .pseat .w.dealer {
    background: linear-gradient(180deg, #f4cf74, #d7a73f);
    color: #241a05;
    box-shadow: inset 0 0 0 1.5px #b98a2e;
  }
  .pseat .n {
    font-size: 12px;
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 70px;
  }
  .pseat .s {
    font-size: 12px;
    font-weight: 800;
    color: #cfe0d8;
    font-variant-numeric: tabular-nums;
  }
  .pseat.turn {
    background: color-mix(in srgb, var(--accent) 30%, transparent);
    box-shadow: inset 0 0 0 1px var(--accent);
  }
  .pseat.riichi {
    background: #e5484d2e;
    box-shadow: inset 0 0 0 1px #e5484d;
  }
  .core {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    padding: 2px;
    flex: 1;
    min-width: 0;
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
  .winhand {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    align-items: flex-end;
    margin: 10px 0;
    padding: 8px;
    border-radius: 12px;
    background: #0c1813;
    box-shadow: inset 0 1px 0 #ffffff0d;
  }
  .wmeld {
    margin-right: 6px;
    line-height: 0;
  }
  .wmeld :global(.melds) {
    border-bottom: none;
    margin: 0;
    padding: 0;
  }
  .wtile {
    margin-left: 9px;
    line-height: 0;
  }
  .wtile :global(.tile) {
    outline: 2px solid var(--gold);
    outline-offset: 1px;
    border-radius: 7px;
  }
  .score-line { color: var(--text); margin: 4px 0 8px; font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .score-line b { font-size: 18px; color: var(--gold); }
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
