<script lang="ts">
  /** One round: entered after a win, or corrected later. */
  import { createEventDispatcher } from 'svelte';
  import Tile from '../Tile.svelte';
  import Scan from '../scan/Scan.svelte';
  import { fuFor, missing, newRound, play, seatWind, SEATS, unpack, valueIn, valueOf, type Game, type Round, type RoundType, type SavedHand, type Win } from '../../lib/physical';
  import { windKanji, windName } from '../../lib/tiles';

  export let game: Game;
  export let round: Round;
  export let at: number;
  /** the round just played, one that was forgotten, or a correction */
  export let how: 'new' | 'insert' | 'edit';
  const dispatch = createEventDispatcher<{ save: Round; cancel: void; remove: void; insert: void }>();

  let r: Round = structuredClone(round);
  // the parent may turn to another round while this stays open
  let was = round;
  $: if (round !== was) (was = round), (r = structuredClone(round));

  const TYPES: [RoundType, string][] = [['win', 'Win'], ['draw', 'Draw'], ['abort', 'Abortive'], ['chombo', 'Chombo'], ['adjust', 'Points']];
  const HAN: [number, number, string][] = [[1, 0, '1 han'], [2, 0, '2 han'], [3, 0, '3 han'], [4, 0, '4 han'], [5, 0, 'Mangan'], [6, 0, 'Haneman'], [8, 0, 'Baiman'], [11, 0, 'Sanbaiman'], [13, 1, 'Yakuman'], [26, 2, 'Double yakuman']];

  $: step = play({ ...game, rounds: [...game.rounds.slice(0, at), r] }).steps[at]!;
  $: pos = step.before;
  $: why = missing(r) || (step.wins.some((w) => w.noYaku) ? 'No yaku' : '');
  $: tsumo = r.from === null;
  $: shownDeltas = (why ? [0, 0, 0, 0] : step.deltas) as [number, number, number, number];

  const has = (l: number[], s: number) => (l.includes(s) ? l.filter((x) => x !== s) : [...l, s]);
  const setWin = (i: number, w: Partial<Win>) => (r.wins = r.wins.map((x, j) => (j === i ? { ...x, ...w } : x)));

  function setType(type: RoundType) {
    r = { ...r, type };
    if (type === 'win' && !r.wins.length) r.wins = [{ seat: 0, han: 0, fu: 30, yakuman: 0 }];
    if (type === 'draw') r.tenpai = [...new Set([...r.tenpai, ...r.riichi])];
  }
  function setSeat(i: number, seat: number) {
    if (r.from === seat) r.from = r.wins[i]!.seat; // they change places
    // a double riichi and ippatsu were the other player's
    const { hand } = r.wins[i]!;
    if (seat !== r.wins[i]!.seat) setWin(i, { seat, ...(hand && { hand: { ...hand, s: { ...hand.s, riichi: 0 as const, ippatsu: false } } }) });
    if (r.from === null) r.wins = r.wins.slice(0, 1);
  }
  function setFrom(from: number | null) {
    r.from = from;
    if (from === null) r.wins = r.wins.slice(0, 1);
    r.wins = r.wins.map(fit);
  }
  const fit = (w: Win): Win => (w.hand || w.han > 4 || fuFor(w.han, r.from === null).includes(w.fu) ? w : { ...w, fu: 30 });
  const setHan = (i: number, han: number, yakuman: number) => setWin(i, fit({ ...r.wins[i]!, han, yakuman, hand: undefined }));
  function toggleRiichi(s: number) {
    r.riichi = has(r.riichi, s);
    const on = r.riichi.includes(s);
    if (r.type === 'draw' && on && !r.tenpai.includes(s)) r.tenpai = [...r.tenpai, s];
  }
  function another() {
    const free = SEATS.find((s) => s !== r.from && !r.wins.some((w) => w.seat === s));
    if (free !== undefined) r.wins = [...r.wins, { seat: free, han: 0, fu: 30, yakuman: 0 }];
  }

  // ---- the camera ----
  let scanning: number | null = null;
  $: scanSeat = scanning === null ? 0 : r.wins[scanning]!.seat;
  const known = (seat: number, l: number[]) => ({ tsumo: r.from === null, seat: seatWind(seat, pos.dealer), round: pos.wind, riichi: (l.includes(seat) ? 1 : 0) as 0 | 1 | 2 });
  function scanAt(i: number) {
    const w = r.wins[i]!;
    const k = known(w.seat, r.riichi);
    return k.riichi && w.hand?.s.riichi === 2 ? { ...k, riichi: 2 as const } : k;
  }
  function use(hand: SavedHand) {
    const i = scanning!;
    const { seat } = r.wins[i]!;
    const v = valueOf(hand, {});
    if (v) setWin(i, { han: v.han, fu: v.fu, yakuman: v.yakuman, hand });
    if (!!hand.s.riichi !== r.riichi.includes(seat)) r.riichi = has(r.riichi, seat);
    scanning = null;
  }
  $: yakuOf = (w: Win) => valueIn(w, r, pos)?.yaku.join(' · ') ?? 'No yaku';

  function save() {
    // only what this kind of round uses
    const { type, riichi, from, wins, tenpai, nagashi, seat, deltas } = r;
    const clean: Record<RoundType, Partial<Round>> = { win: { riichi, from, wins }, draw: { riichi, tenpai, nagashi }, abort: { riichi }, chombo: { riichi, seat }, adjust: { deltas } };
    // the value a scan has in this seat, for as long as it can't be read again
    if (type === 'win') {
      clean.win.wins = wins.map((w) => {
        const s = step.wins.find((x) => x.seat === w.seat);
        return s ? { ...w, han: s.han, fu: s.fu, yakuman: s.yakuman } : w;
      });
    }
    dispatch('save', newRound(type, clean[type]));
  }
  const shift = (s: number, by: number) => (r.deltas = r.deltas.map((d, i) => (i === s ? d + by : d)));
  const signed = (n: number) => (n ? (n > 0 ? '+' : '−') + Math.abs(n).toLocaleString() : '0');
</script>

{#if scanning !== null}
  <Scan at={scanAt(scanning)} saved={r.wins[scanning]?.hand ?? null} on:use={(e) => use(e.detail)} on:close={() => (scanning = null)} />
{:else}
  <div class="page">
    <header>
      <h1 class="serif">{windName(pos.wind)} {pos.kyoku}{#if pos.honba}<small>{pos.honba} honba</small>{/if}</h1>
      <button class="btn small" on:click={() => dispatch('cancel')}>Cancel</button>
    </header>

    {#if how !== 'new'}
      <div class="seg full types">{#each TYPES as [t, n]}<button class:on={r.type === t} on:click={() => setType(t)}>{n}</button>{/each}</div>
    {/if}

    {#if r.type === 'win'}
      {#each r.wins as w, i (i)}
        {@const scored = step.wins.find((x) => x.seat === w.seat)}
        <section class="paper">
          <div class="head">
            <h2>Winner</h2>
            {#if i}<button class="link" on:click={() => (r.wins = r.wins.filter((_, j) => j !== i))}>Remove</button>{/if}
          </div>
          <div class="seg full who">
            {#each SEATS as s}
              <button class:on={w.seat === s} disabled={r.wins.some((x, j) => j !== i && x.seat === s)} on:click={() => setSeat(i, s)}><i>{windKanji(seatWind(s, pos.dealer))}</i>{game.names[s]}</button>
            {/each}
          </div>

          {#if w.hand}
            <button class="tiles" aria-label="Edit the hand" on:click={() => (scanning = i)}>
              {#each unpack(w.hand).hand as t}<span class="t" class:side={t.side}><Tile kind={t.kind} red={t.red} back={t.back} size={22} rotate={t.side ? 90 : 0} plain /></span>{/each}
            </button>
            <p class="yaku">{yakuOf(w)}</p>
            <div class="two">
              <button class="btn" on:click={() => (scanning = i)}>Edit the hand</button>
              <button class="btn" on:click={() => setWin(i, fit({ ...w, ...(scored && { han: scored.han, fu: scored.fu, yakuman: scored.yakuman }), hand: undefined }))}>Remove the hand</button>
            </div>
          {:else}
            <button class="btn primary scan" on:click={() => (scanning = i)}>Scan the hand</button>
          {/if}

          <div class="han">
            {#each HAN as [h, y, n]}
              {@const v = w.hand && scored ? scored : w}
              <button class:on={y ? v.yakuman === y : !v.yakuman && (h === v.han || (h === 6 && v.han === 7) || (h === 8 && (v.han === 9 || v.han === 10)) || (h === 11 && v.han === 12))} class:wide={h > 4} on:click={() => setHan(i, h, y)}>{n}</button>
            {/each}
          </div>
          {#if !w.hand && w.han > 0 && w.han < 5}
            <h2 class="fuh">Fu</h2>
            <div class="han fu">{#each fuFor(w.han, tsumo) as f}<button class:on={w.fu === f} on:click={() => setWin(i, { fu: f })}>{f}</button>{/each}</div>
          {/if}
          {#if scored && !scored.noYaku && (scored.han || scored.yakuman)}
            <p class="worth"><span>{scored.yakuman ? '' : scored.han > 4 ? (w.hand ? `${scored.han} han` : '') : `${scored.han} han ${scored.fu} fu`} {scored.limit}</span><strong class="serif">{scored.points.toLocaleString()}</strong></p>
          {/if}
        </section>
      {/each}

      <section class="paper">
        <h2>Won by</h2>
        <div class="seg full who">
          <button class:on={tsumo} on:click={() => setFrom(null)}>Tsumo</button>
          {#each SEATS.filter((s) => !r.wins.some((w) => w.seat === s)) as s}<button class:on={r.from === s} on:click={() => setFrom(s)}><i>Ron</i>{game.names[s]}</button>{/each}
        </div>
        {#if !tsumo && r.wins.length < 3}<button class="btn more" on:click={another}>Another winner</button>{/if}
      </section>
    {/if}

    {#if r.type === 'draw'}
      <section class="paper">
        <h2>Tenpai</h2>
        <div class="seg full who">{#each SEATS as s}<button class:on={r.tenpai.includes(s)} aria-pressed={r.tenpai.includes(s)} disabled={r.riichi.includes(s)} on:click={() => (r.tenpai = has(r.tenpai, s))}>{game.names[s]}</button>{/each}</div>
        <h2 class="fuh">Nagashi mangan</h2>
        <div class="seg full who">{#each SEATS as s}<button class:on={r.nagashi.includes(s)} aria-pressed={r.nagashi.includes(s)} on:click={() => (r.nagashi = has(r.nagashi, s))}>{game.names[s]}</button>{/each}</div>
      </section>
    {/if}

    {#if r.type === 'chombo'}
      <section class="paper">
        <h2>Chombo by</h2>
        <div class="seg full who">{#each SEATS as s}<button class:on={r.seat === s} on:click={() => (r.seat = s)}>{game.names[s]}</button>{/each}</div>
      </section>
    {:else if r.type === 'adjust'}
      <section class="paper">
        {#each SEATS as s}
          <div class="rrow">
            <span class="nm">{game.names[s]}</span>
            <div class="step">
              <button aria-label="{game.names[s]}: 1000 less" on:click={() => shift(s, -1000)}>−1000</button>
              <button aria-label="{game.names[s]}: 100 less" on:click={() => shift(s, -100)}>−100</button>
              <button aria-label="{game.names[s]}: 100 more" on:click={() => shift(s, 100)}>+100</button>
              <button aria-label="{game.names[s]}: 1000 more" on:click={() => shift(s, 1000)}>+1000</button>
            </div>
          </div>
        {/each}
      </section>
    {:else}
      <section class="paper">
        <h2>Riichi</h2>
        <div class="seg full who">{#each SEATS as s}<button class:on={r.riichi.includes(s)} aria-pressed={r.riichi.includes(s)} on:click={() => toggleRiichi(s)}>{game.names[s]}</button>{/each}</div>
      </section>
    {/if}

    {#if how === 'edit'}
      <div class="two">
        <button class="btn" on:click={() => dispatch('insert')}>Add a round before</button>
        <button class="btn del" on:click={() => dispatch('remove')}>Delete</button>
      </div>
    {/if}
  </div>

  <div class="total paper" aria-live="polite">
    <div class="sum">
      {#each SEATS as s (s)}<span><b>{game.names[s]}</b><em class:up={shownDeltas[s] > 0} class:down={shownDeltas[s] < 0}>{why ? '–' : signed(shownDeltas[s] ?? 0)}</em></span>{/each}
    </div>
    <button class="btn primary" disabled={!!why} on:click={save}>{why || 'Save'}</button>
  </div>
{/if}

<style>
  .page {
    height: 100%;
    max-width: 560px;
    margin: 0 auto;
    padding: max(10px, env(safe-area-inset-top)) 12px 150px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .page > * {
    flex: none;
  }
  header,
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h1 {
    margin: 0;
    font-size: 24px;
    font-weight: 800;
  }
  h1 small {
    margin-left: 10px;
    font-size: 15px;
    color: var(--muted);
  }
  h2 {
    margin: 0 0 8px;
    font-size: 13px;
    font-weight: 700;
    color: var(--muted);
  }
  .fuh {
    margin-top: 14px;
  }
  .btn {
    box-shadow: none;
  }
  .btn.small {
    min-height: 44px;
    padding: 0 14px;
    font-size: 14px;
  }
  section {
    padding: 12px;
    border-radius: 12px;
    box-shadow: none;
  }
  .link {
    margin: -8px 0 0;
    padding: 8px 0 8px 12px;
    border: 0;
    background: none;
    color: var(--bad);
    font-size: 13px;
  }
  .seg {
    display: flex;
    border: 1px solid var(--line);
    border-radius: 9px;
    overflow: hidden;
  }
  .seg button {
    flex: 1 1 0;
    min-width: 0;
    min-height: 44px;
    padding: 4px;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 14px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .types button {
    font-size: 13px;
  }
  .seg button + button {
    border-left: 1px solid var(--line);
  }
  .seg button.on,
  .han button.on {
    background: var(--panel-2);
    color: var(--text);
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .seg button:disabled:not(.on) {
    opacity: 0.35;
  }
  .who i {
    display: block;
    font-style: normal;
    font-family: var(--brush);
    font-size: 17px;
    line-height: 1.1;
  }
  .scan {
    width: 100%;
    margin-top: 12px;
    padding: 15px;
    font-family: var(--serif);
    font-size: 18px;
    font-weight: 800;
  }
  .tiles {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 3px 1px;
    width: 100%;
    margin-top: 12px;
    padding: 0;
    border: 0;
    background: none;
  }
  .tiles .t {
    display: grid;
    place-items: center;
    pointer-events: none;
  }
  .tiles .t.side {
    width: 30px;
    height: 22px;
  }
  .yaku {
    margin: 8px 0 0;
    font-size: 14px;
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .two .btn {
    padding: 11px 6px;
    font-size: 14px;
  }
  section .two {
    margin-top: 10px;
  }
  .del {
    color: var(--bad);
  }
  .han {
    display: grid;
    grid-template-columns: repeat(12, 1fr);
    gap: 6px;
    margin-top: 12px;
  }
  .han button {
    grid-column: span 3;
    min-height: 44px;
    padding: 2px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: none;
    color: var(--muted);
    font-size: 14px;
    font-weight: 600;
  }
  .han button.wide {
    grid-column: span 4;
  }
  .han.fu {
    grid-template-columns: repeat(6, 1fr);
    margin-top: 0;
  }
  .han.fu button {
    grid-column: auto;
  }
  .worth {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin: 12px 0 0;
    font-size: 14px;
  }
  .worth strong {
    font-size: 24px;
    color: var(--gold);
  }
  .more {
    width: 100%;
    margin-top: 10px;
  }
  .rrow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 5px 0;
  }
  .nm {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--serif);
    font-weight: 800;
  }
  .step {
    flex: none;
    display: flex;
    border: 1px solid var(--line);
    border-radius: 9px;
  }
  .step button {
    min-height: 44px;
    padding: 0 9px;
    border: 0;
    background: none;
    color: var(--text);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
  .step button + button {
    border-left: 1px solid var(--line);
  }
  .total {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 10;
    max-width: 560px;
    margin: 0 auto;
    padding: 10px 14px max(12px, env(safe-area-inset-bottom));
    border-radius: 14px 14px 0 0;
  }
  .sum {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
    margin-bottom: 9px;
    text-align: center;
  }
  .sum b,
  .sum em {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sum b {
    font-size: 12px;
    font-weight: 600;
    color: var(--muted);
  }
  .sum em {
    font-style: normal;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .sum em.up {
    color: var(--good);
  }
  .sum em.down {
    color: var(--bad);
  }
  .total .btn {
    width: 100%;
    padding: 13px;
  }
  @media (orientation: landscape) and (max-height: 500px) {
    .total {
      display: flex;
      align-items: center;
      gap: 12px;
      padding-block: 6px;
    }
    .sum {
      flex: 2;
      margin: 0;
    }
    .total .btn {
      flex: 1;
    }
    .page {
      padding-bottom: 80px;
    }
  }
</style>
