<script lang="ts">
  import Pond from './Pond.svelte';
  import MeldRow from './MeldRow.svelte';
  import HandBar from './HandBar.svelte';
  import Tile from './Tile.svelte';
  import { windName, doraFromIndicator, yakuEnglish } from '../lib/tiles';
  import { uiScale } from '../lib/ui';
  import { discardArmed } from '../lib/hand';
  import { spotKind } from '../lib/groups';
  import { doraKinds } from '../lib/tiles';
  import type { PlayerView, Action } from '@mahjong/shared';

  export let view: PlayerView;
  // every Tile on screen reads this to give the current dora its holo sheen
  $: doraKinds.set(new Set(view.doraIndicators.map(doraFromIndicator)));
  export let onAct: (a: Action) => void = () => {};
  export let onNext: () => void = () => {};
  export let onNewGame: () => void = () => location.reload();

  $: z = (n: number) => Math.round(n * $uiScale);

  // The four play areas are ONE rectangle (--wm long × --hm thick), rotated per
  // seat. Its length is capped by BOTH the board width (top/bottom) and the board
  // height (the sides stood on end must fit between the top & bottom bars), so on
  // a short board the rectangles aren't full width — the height is the limit.
  let boardW = 0;
  let boardH = 0;
  const HUB_W = 150; // keep in sync with .hub width
  // Discard tile size — smaller than the hand so a full pond fits the frame.
  $: PT = z(15);
  // Thickness holds 3 rows of discards, but is CAPPED so the two side bars plus
  // the hub always fit the board width — the sides can never reach the centre.
  $: HM = Math.max(z(40), Math.min(Math.round(PT * (4 / 3)) * 3 + 14, (boardW - HUB_W - 44) / 2));
  // Length is capped by board width (top/bottom) and board height (side bars),
  // with margins so the rectangles breathe.
  $: wm = Math.max(z(140), Math.min(boardW - 28, boardH - 2 * HM - z(40)));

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
  $: seatLetter = (seat: number) => windName(windKind(seat)).charAt(0); // E/S/W/N
  $: isTurn = (seat: number) => view.phase === 'playing' && view.turn === seat;
  $: seatOf = (i: number) => view.seats[i];

  // Place the winning tile IN its sorted spot among the concealed tiles, so it
  // reads as part of the pair/set it completes instead of floating alone at the
  // end. The inserted tile is flagged `win` so it still gets the gold highlight.
  function winHand(concealed: { kind: number; red?: boolean }[], winTile: { kind: number; red?: boolean }) {
    const tiles = concealed.map((t) => ({ kind: t.kind, red: !!t.red, win: false }));
    const wk = winTile.kind;
    const suited = wk < 27;
    const sameSuit = (k: number) => suited && k < 27 && Math.floor(k / 9) === Math.floor(wk / 9);
    let at = -1;
    // 1) right after a matching tile (completes a pair/triplet)
    for (let i = tiles.length - 1; i >= 0; i--) if (tiles[i]!.kind === wk) { at = i + 1; break; }
    // 2) else right after a lower neighbour in the same suit (completes a run)
    if (at < 0) for (let i = tiles.length - 1; i >= 0; i--) {
      const k = tiles[i]!.kind;
      if (sameSuit(k) && (k === wk - 1 || k === wk - 2)) { at = i + 1; break; }
    }
    // 3) else just sorted into place
    if (at < 0) { at = tiles.findIndex((t) => t.kind > wk); if (at < 0) at = tiles.length; }
    tiles.splice(at, 0, { kind: wk, red: !!winTile.red, win: true });
    return tiles;
  }
  // only draw the pond's frame once a seat has something in it, so the opening
  // board isn't a ring of empty outlined pills
</script>

<div class="wrap">
  <div class="board" class:droptarget={$discardArmed} class:spotting={$spotKind != null} bind:clientWidth={boardW} bind:clientHeight={boardH}>
    <!-- discards around a central scoreboard hub -->
    <div class="square" style="--wm:{wm}px;--hm:{HM}px">
      <!-- one identical play area per seat; sides are the same rectangle rotated
           90, toimen 180. Discards sit top-right with melds inline to their right. -->
      <div class="area you"><Pond discards={seatOf(you).discards} size={PT} /><MeldRow melds={seatOf(you).melds} owner={you} size={PT} maxWidth={z(90)} /></div>
      <div class="area top"><Pond discards={seatOf(top).discards} size={PT} /><MeldRow melds={seatOf(top).melds} owner={top} size={PT} maxWidth={z(90)} /></div>
      <div class="area left"><Pond discards={seatOf(left).discards} size={PT} /><MeldRow melds={seatOf(left).melds} owner={left} size={PT} maxWidth={z(90)} /></div>
      <div class="area right"><Pond discards={seatOf(right).discards} size={PT} /><MeldRow melds={seatOf(right).melds} owner={right} size={PT} maxWidth={z(90)} /></div>

      <div class="hub">
        <div class="pseat t" class:turn={isTurn(top)} class:riichi={seatOf(top).riichi} style="--tone:{TONES.top}">
          <span class="w" class:dealer={top === view.dealer}>{seatLetter(top)}</span>
          <span class="n">{seatOf(top).name}</span>
          <span class="s">{seatOf(top).score.toLocaleString()}</span>
          {#if seatOf(top).riichi}<span class="rstick" title="riichi"></span>{/if}
        </div>
        <div class="hmid">
          <div class="plane">
            <div class="pseat l" class:turn={isTurn(left)} class:riichi={seatOf(left).riichi} style="--tone:{TONES.left}">
              <span class="w" class:dealer={left === view.dealer}>{seatLetter(left)}</span>
              <span class="n">{seatOf(left).name}</span>
              <span class="s">{seatOf(left).score.toLocaleString()}</span>
          {#if seatOf(left).riichi}<span class="rstick" title="riichi"></span>{/if}
            </div>
          </div>
          <div class="core">
            <div class="round">{windName(view.roundWind)} {view.kyoku}</div>
            <div class="dora">
              {#each view.doraIndicators as ind (ind)}<Tile kind={ind} size={z(26)} />{/each}
            </div>
            <div class="wall"><b>{view.wallRemaining}</b><span>left</span></div>
          </div>
          <div class="plane">
            <div class="pseat r" class:turn={isTurn(right)} class:riichi={seatOf(right).riichi} style="--tone:{TONES.right}">
              <span class="w" class:dealer={right === view.dealer}>{seatLetter(right)}</span>
              <span class="n">{seatOf(right).name}</span>
              <span class="s">{seatOf(right).score.toLocaleString()}</span>
          {#if seatOf(right).riichi}<span class="rstick" title="riichi"></span>{/if}
            </div>
          </div>
        </div>
        <!-- the table's sticks, in the open mat just below the hub: honba (100)
             and riichi deposits (1000) -->
        {#if view.honba > 0 || view.riichiSticks > 0}
          <div class="tsticks">
            {#if view.honba > 0}
              <div class="pile" title="{view.honba} honba">
                <div class="sticks">{#each Array(Math.min(view.honba, 5)) as _}<i class="stick honba"></i>{/each}</div>
                <b>{view.honba}</b>
              </div>
            {/if}
            {#if view.riichiSticks > 0}
              <div class="pile" title="{view.riichiSticks} riichi deposit{view.riichiSticks === 1 ? '' : 's'}">
                <div class="sticks">{#each Array(Math.min(view.riichiSticks, 5)) as _}<i class="stick dep"></i>{/each}</div>
                <b>{view.riichiSticks}</b>
              </div>
            {/if}
          </div>
        {/if}
        <div class="pseat b" class:turn={isTurn(you)} class:riichi={seatOf(you).riichi} style="--tone:{TONES.you}">
          <span class="w" class:dealer={you === view.dealer}>{seatLetter(you)}</span>
          <span class="n">{seatOf(you).name}</span>
          <span class="s">{seatOf(you).score.toLocaleString()}</span>
          {#if seatOf(you).riichi}<span class="rstick" title="riichi"></span>{/if}
        </div>
      </div>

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
          {#if r.type === 'win'}
            {#each r.wins as w}
              {@const open = (w.melds ?? []).filter((m) => m.type !== 'ankan').length > 0}
              <div class="win">
                <div class="whorow">
                  <span class="stamp" class:ron={!w.tsumo}>{w.tsumo ? 'TSUMO' : 'RON'}</span>
                  <span class="who">{seatOf(w.seat).name}</span>
                  {#if !w.tsumo}<span class="fromn">off {seatOf(w.from).name}</span>{/if}
                  <span class="hclass">{open ? 'open' : 'closed'}</span>
                </div>
                {#if w.concealed}
                  <div class="winhand">
                    {#each winHand(w.concealed, w.winTile) as t}
                      {#if t.win}<span class="wtile"><Tile kind={t.kind} red={t.red} size={26} /></span>
                      {:else}<Tile kind={t.kind} red={t.red} size={26} />{/if}
                    {/each}
                    {#if (w.melds ?? []).length}
                      <span class="wsep"></span>
                      {#each w.melds ?? [] as m}<span class="wmeld"><MeldRow melds={[m]} owner={w.seat} size={24} reveal /></span>{/each}
                    {/if}
                  </div>
                {/if}
                <div class="dorarow">
                  <span class="dlabel">Dora</span>
                  {#each view.doraIndicators as ind (ind)}<Tile kind={doraFromIndicator(ind)} size={24} />{/each}
                </div>
                <div class="ledger">
                  {#each w.score.yaku as y}
                    <div class="lrow">
                      <span class="ly">
                        <span class="yn">{y.name}</span>
                        {#if yakuEnglish(y.name)}<span class="yen">{yakuEnglish(y.name)}</span>{/if}
                      </span>
                      <span class="dots"></span>
                      <span class="lh">{y.han}<small>han</small></span>
                    </div>
                  {/each}
                </div>
                <div class="scoreline">
                  <span class="sl-hf">{w.score.han} han · {w.score.fu} fu</span>
                  {#if w.score.limit}<span class="sl-limit">{w.score.limit}</span>{/if}
                </div>
                <div class="hero">{w.score.points.toLocaleString()}<span class="pts">pts</span></div>
              </div>
            {/each}
          {:else}
            <h2>{r.type === 'draw' ? 'Exhaustive draw' : 'Abortive draw'}</h2>
            {#if r.type === 'draw'}
              <div class="tenpai">tenpai: {(r.tenpai ?? []).map((s) => seatOf(s).name).join(', ') || 'none'}</div>
            {/if}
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
    justify-content: space-between;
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
  /* a tapped hand tile: every visible copy on the mat lights up, the rest steps back */
  .board :global(.tile) {
    transition: opacity 0.18s ease, filter 0.18s ease;
  }
  .board.spotting :global(.tile:not(.spot)) {
    opacity: 0.38;
  }
  .board :global(.tile.spot) {
    opacity: 1 !important;
    position: relative;
    z-index: 2;
  }
  .board :global(.tile.spot img) {
    filter: drop-shadow(1.5px 0 0 #ffe066) drop-shadow(-1.5px 0 0 #ffe066)
      drop-shadow(0 1.5px 0 #ffe066) drop-shadow(0 -1.5px 0 #ffe066)
      drop-shadow(0 0 6px #ffe066aa);
    animation: spotpulse 1.4s ease-in-out infinite;
  }
  @keyframes spotpulse {
    50% { filter: drop-shadow(1.5px 0 0 #ffe066) drop-shadow(-1.5px 0 0 #ffe066)
      drop-shadow(0 1.5px 0 #ffe066) drop-shadow(0 -1.5px 0 #ffe066)
      drop-shadow(0 0 12px #ffe066); }
  }
  .board {
    position: relative;
    flex: 1 1 auto;
    align-self: center;
    /* fill the height between the top of the screen and the hand: the four ponds
       frame the open centre (hub) around the edges */
    width: min(100%, 430px);
    height: auto;
    min-height: 0;
    max-height: 720px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 8px;
    margin: 6px auto 0;
    background:
      radial-gradient(135% 100% at 50% 30%, #ffffff0c, transparent 45%),
      radial-gradient(120% 95% at 50% 36%, var(--felt-core), var(--felt-edge) 78%);
    border-radius: 24px;
    /* felt sits in a well: deep edge vignette + a thin dark rail, no hairline div border */
    box-shadow: inset 0 0 70px #0006, inset 0 0 160px #00000055, inset 0 0 0 1px #0007,
      0 14px 40px #0008;
    min-height: 0;
    overflow: hidden;
    transition: box-shadow 0.12s ease;
  }
  /* lit while a tile is dragged over the mat, ready to be discarded */
  .board.droptarget {
    box-shadow: inset 0 0 70px #0006, inset 0 0 160px #00000055,
      inset 0 0 0 2px color-mix(in srgb, var(--accent) 85%, transparent),
      inset 0 0 60px color-mix(in srgb, var(--accent) 22%, transparent), 0 14px 40px #0008;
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
  }
  /* ONE play-area rectangle (--wm × --hm), rendered identically for every seat and
     rotated into place: you 0, toimen 180, left +90, right -90. Discards sit in the
     rectangle's top-right with the open melds inline to their right. */
  .area {
    position: absolute;
    box-sizing: border-box;
    width: var(--wm);
    height: var(--hm);
    display: flex;
    flex-direction: row;
    align-items: flex-start; /* top of the rectangle */
    justify-content: flex-start; /* discards on the left, melds just to their right */
    gap: 16px;
    padding: 6px 11px;
    background: #0000002b;
    border-radius: 14px;
    overflow: hidden;
  }
  .area.you {
    left: 50%;
    bottom: 10px;
    transform: translateX(-50%);
  }
  .area.top {
    left: 50%;
    top: 10px;
    transform: translateX(-50%) rotate(180deg);
  }
  /* the sides are the same rectangle stood on end: rotate about centre, then
     slide so the (now vertical) bar hugs the left/right edge, centred vertically */
  .area.left {
    top: 50%;
    left: 10px;
    transform: translate(calc(var(--hm) / 2 - var(--wm) / 2), calc(-1 * var(--hm) / 2)) rotate(90deg);
  }
  .area.right {
    top: 50%;
    right: 10px;
    transform: translate(calc(var(--wm) / 2 - var(--hm) / 2), calc(-1 * var(--hm) / 2)) rotate(-90deg);
  }

  /* ---- central scoreboard hub: a flat compass plate ---- */
  .hub {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 5px;
    width: 150px;
    color: #eef3f0;
    background: radial-gradient(130% 130% at 50% 0%, #19332c8c, #0b1a1596);
    border: 1px solid #ffffff14;
    border-radius: 14px;
    padding: 7px 6px;
    box-shadow: 0 8px 22px #00000066, inset 0 1px 0 #ffffff10;
  }
  .hmid {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-height: 104px;
  }
  .pseat {
    display: flex;
    align-items: center;
    gap: 5px;
    border-radius: 8px;
    padding: 3px 6px;
    background: transparent;
  }
  .pseat.t,
  .pseat.b {
    justify-content: center;
  }
  /* left/right seats: rotated to face their player, centred in a narrow lane */
  .plane {
    position: relative;
    width: 24px;
    flex: none;
    align-self: stretch;
  }
  .pseat.l,
  .pseat.r {
    position: absolute;
    top: 50%;
    left: 50%;
    gap: 5px;
    white-space: nowrap;
  }
  .pseat.l {
    transform: translate(-50%, -50%) rotate(90deg);
  }
  .pseat.r {
    transform: translate(-50%, -50%) rotate(-90deg);
  }
  /* seat position badge: E / S / W / N, tinted to the player's tone */
  .pseat .w {
    display: inline-grid;
    place-items: center;
    width: 20px;
    height: 20px;
    flex: none;
    border-radius: 6px;
    color: #eef3f0;
    background: radial-gradient(120% 120% at 50% 20%, #33443d, #1d2a25);
    box-shadow: inset 0 0 0 1.5px var(--tone);
    font: 800 12px/1 ui-sans-serif, system-ui, sans-serif;
  }
  .pseat .w.dealer {
    background: linear-gradient(180deg, #f4cf74, #d7a73f);
    color: #241a05;
    box-shadow: inset 0 0 0 1.5px #b98a2e;
  }
  .pseat .n {
    font-size: 11.5px;
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 62px;
  }
  .pseat.l .n,
  .pseat.r .n {
    max-width: 44px;
  }
  .pseat .s {
    font-size: 11.5px;
    font-weight: 800;
    color: #d3e2db;
    font-variant-numeric: tabular-nums;
  }
  /* "you" seat: a quiet ring, not a loud banner */
  .pseat.b {
    background: #ffffff0c;
    box-shadow: inset 0 0 0 1px #ffffff26;
  }
  .pseat.turn {
    background: color-mix(in srgb, var(--accent) 30%, transparent);
    box-shadow: inset 0 0 0 1px var(--accent);
  }
  .pseat {
    position: relative;
  }
  /* a riichi player's 1000-point stick, laid just under their name */
  .rstick {
    position: absolute;
    left: 6px;
    right: 6px;
    bottom: -3px;
    height: 5px;
    border-radius: 3px;
    background: radial-gradient(circle at 50% 50%, #e5484d 0 1.8px, transparent 2.2px), linear-gradient(180deg, #ffffff, #d9dfdc);
    box-shadow: 0 1px 3px #0009;
    animation: stickin 0.3s cubic-bezier(0.2, 1.4, 0.4, 1) both;
  }
  @keyframes stickin {
    from { transform: translateY(-6px); opacity: 0; }
  }
  /* table sticks: on the mat just below the hub */
  .tsticks {
    position: absolute;
    top: 100%;
    left: 50%;
    transform: translateX(-50%);
    margin-top: 12px;
    display: flex;
    gap: 18px;
    align-items: center;
    pointer-events: none;
  }
  .pile {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .sticks {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .pile b {
    font-size: 12px;
    font-weight: 800;
    color: #ffffffc8;
    font-variant-numeric: tabular-nums;
  }
  .stick {
    display: block;
    width: 44px;
    height: 8px;
    border-radius: 2px;
    box-shadow: 0 1px 2px #0008;
  }
  /* 100-point (honba) stick: eight dots in the middle, 4 rows of 2 */
  .stick.honba {
    position: relative;
    background: linear-gradient(180deg, #ffffff, #d9dfdc);
  }
  .stick.honba::before {
    content: '';
    position: absolute;
    left: 50%;
    top: 50%;
    width: 14px; /* 4 dot pitches along the stick */
    height: 6px; /* 2 dot pitches across it */
    transform: translate(-50%, -50%);
    background: radial-gradient(circle, #1d2a25 0 1px, transparent 1.3px) 0 0 / 3.5px 3px repeat;
  }
  /* 1000-point (riichi deposit) stick: one red dot */
  .stick.dep {
    background: radial-gradient(circle at 50% 50%, #e5484d 0 2.2px, transparent 2.6px), linear-gradient(180deg, #ffffff, #d9dfdc);
  }
  .core {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    padding: 0 2px;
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
  .win { margin: 2px 0 10px; }
  .whorow { display: flex; align-items: center; gap: 10px; }
  .stamp {
    font-size: 12px;
    font-weight: 900;
    letter-spacing: 2.5px;
    padding: 4px 11px;
    border-radius: 7px;
    color: #241a05;
    background: linear-gradient(180deg, #f4cf74, #d7a73f);
    box-shadow: 0 2px 10px #d7a73f55;
  }
  .stamp.ron {
    background: linear-gradient(180deg, #ef6a6a, #d8443f);
    color: #2a0a07;
    box-shadow: 0 2px 10px #d8443f55;
  }
  .who { font-weight: 800; font-size: 16px; }
  .fromn { font-size: 13px; color: var(--muted); font-weight: 600; }
  .hclass {
    margin-left: auto;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    color: #cfe0d8;
    border: 1px solid #ffffff2b;
    border-radius: 999px;
    padding: 2px 9px;
  }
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
  .wsep {
    width: 1px;
    align-self: stretch;
    margin: 2px 6px;
    background: #ffffff1f;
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
    line-height: 0;
    transform: translateY(-3px); /* lift the winning tile a touch, in its group */
  }
  .wtile :global(.tile img) {
    filter: drop-shadow(2px 0 0 var(--gold)) drop-shadow(-2px 0 0 var(--gold))
      drop-shadow(0 2px 0 var(--gold)) drop-shadow(0 -2px 0 var(--gold));
  }
  .ledger { display: flex; flex-direction: column; gap: 7px; margin: 12px 0 2px; }
  .lrow { display: flex; align-items: center; gap: 8px; }
  .ly { display: flex; flex-direction: column; white-space: nowrap; }
  .yn { font-size: 13px; font-weight: 700; color: var(--text); }
  .yen { font-size: 10px; color: var(--muted); margin-top: 1px; letter-spacing: 0.2px; }
  .dots { flex: 1; border-bottom: 1px dotted #ffffff33; align-self: center; }
  .lh { color: #cfe0d8; font-weight: 800; font-variant-numeric: tabular-nums; white-space: nowrap; align-self: center; }
  .lh small { font-size: 10px; font-weight: 600; opacity: 0.6; margin-left: 2px; }
  .dorarow {
    display: flex;
    align-items: center;
    gap: 4px;
    margin: 10px 0 2px;
  }
  .dlabel {
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    color: var(--muted);
    margin-right: 4px;
  }
  .scoreline {
    display: flex;
    align-items: baseline;
    gap: 10px;
    margin-top: 10px;
  }
  .sl-hf { font-size: 14px; font-weight: 700; color: var(--text); font-variant-numeric: tabular-nums; }
  .sl-limit {
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 2px;
    text-transform: uppercase;
    color: var(--gold);
  }
  .hero {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-size: 56px;
    font-weight: 900;
    line-height: 1;
    color: var(--gold);
    font-variant-numeric: tabular-nums;
    text-shadow: 0 0 26px color-mix(in srgb, var(--gold) 45%, transparent);
    margin-top: 2px;
    animation: heropop 0.45s cubic-bezier(0.2, 1.2, 0.3, 1) both;
  }
  .pts { font-size: 13px; font-weight: 700; color: var(--muted); letter-spacing: 1px; text-transform: uppercase; }
  @keyframes heropop {
    from { transform: scale(0.72); opacity: 0; }
    to { transform: scale(1); opacity: 1; }
  }
  .tenpai { color: var(--muted); margin-top: 8px; }
  .next { width: 100%; margin-top: 16px; padding: 12px; }
</style>
