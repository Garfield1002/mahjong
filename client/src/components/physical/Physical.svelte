<script lang="ts">
  /**
   * The score of a game with real tiles: the phone lies in the middle of the
   * table, and each side of the screen faces its player.
   */
  import { onDestroy, onMount } from 'svelte';
  import { cubicOut } from 'svelte/easing';
  import { tweened } from 'svelte/motion';
  import { scale } from 'svelte/transition';
  import Seal from '../Seal.svelte';
  import Setup from './Setup.svelte';
  import Rounds from './Rounds.svelte';
  import RoundEditor from './RoundEditor.svelte';
  import Final from './Final.svelte';
  import { load, newRound, play, save, seatWind, SEATS, standings, tilesOf, valueIn, type Game, type Pos, type Round, type Step } from '../../lib/physical';
  import { cutin, CUTIN_MS, haptic, handName, reducedMotion, shake, showCutin, tierOf, YAKUMAN_KANJI } from '../../lib/fx';
  import { keepGame, dropGame } from '../../lib/players';
  import { play as sound } from '../../lib/sound';
  import { windKanji, windName } from '../../lib/tiles';

  let game: Game | null = load();
  const opened = game;
  $: if (game) save(game);
  $: state = game && play(game);
  $: now = state?.now;
  // a finished game goes into everyone's ratings; played on or corrected, it follows
  $: if (game && state && game !== opened) rateIt(game, state);
  function rateIt(g: Game, s: NonNullable<typeof state>) {
    if (!s.over || !g.rounds.length) return dropGame(g.id);
    keepGame({ id: g.id, where: 'table', seats: standings(g, s.now).map((p) => ({ name: g.names[p.seat]!, score: p.score, final: Math.round(p.final * 10) / 10 })) });
  }

  let setup: 'new' | 'edit' | null = null;
  let rounds = false;
  /** the player whose menu is open */
  let menu: number | null = null;
  /** a drawn hand: each player says tenpai or not */
  let draw: { tenpai: number[]; nagashi: number[] } | null = null;
  /** the round being entered or corrected; `at` is its place in the game */
  let editing: { round: Round; at: number; how: 'new' | 'insert' | 'edit' } | null = null;
  let final = !!game && play(game).over;
  /** the places were shown before */
  let quiet = true;

  // ---- the screen stays on ----
  onMount(() => {
    let lock: { release(): Promise<void> } | null = null;
    const hold = async () => {
      if (document.visibilityState !== 'visible') return;
      lock = await (navigator as any).wakeLock?.request('screen').catch(() => null);
    };
    void hold();
    document.addEventListener('visibilitychange', hold);
    return () => {
      document.removeEventListener('visibilitychange', hold);
      void lock?.release();
    };
  });

  // ---- what the last round changed, shown by each score until the next one is in ----
  $: shown = held ? null : (state?.steps[state.steps.length - 1]?.deltas ?? null);
  /** Undo is there for a while only */
  let hide: ReturnType<typeof setTimeout> | undefined;
  function undoFor(ms: number) {
    clearTimeout(hide);
    hide = setTimeout(() => (last = null), ms);
  }

  const has = (l: number[], s: number) => (l.includes(s) ? l.filter((x) => x !== s) : [...l, s]);

  /** the game before the last round, for a slip of the finger */
  let last: Game | null = null;
  function add(round: Round) {
    if (!game) return;
    // taken back from where it was entered
    if (rounds) (before = game.rounds), (last = null);
    else last = game;
    const laid = game.riichi;
    game = { ...game, rounds: [...game.rounds, round], riichi: round.type === 'adjust' ? game.riichi : [] };
    const p = play(game);
    const step = p.steps[p.steps.length - 1]!;
    // from the list of rounds, or with motion off: no show
    if (rounds || reducedMotion()) {
      if (!rounds) moment(step);
      undoFor(8000);
      quiet = !!rounds;
      final = p.over;
      return;
    }
    // the table holds still for the moment, then the points move
    held = { pos: step.before, riichi: laid };
    clearTimeout(beat);
    beat = setTimeout(() => {
      held = null;
      undoFor(8000);
      pay(step.deltas);
      if (!p.over) return;
      ending = true;
      beat = setTimeout(() => ((ending = false), (quiet = false), (final = true)), 2200);
    }, moment(step));
  }

  // ---- the punch ----
  let held: { pos: Pos; riichi: number[] } | null = null;
  /** the last hand is paid: the places come next */
  let ending = false;
  let beat: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => (clearTimeout(beat), clearTimeout(hide)));
  /** what just happened, facing whoever did it; how long it holds the table (ms) */
  function moment({ round: r, wins, before: at }: Step): number {
    if (!game) return 0;
    if (r.type === 'chombo') {
      haptic([60, 60, 60]);
      shake();
      sound('beat');
      return 0;
    }
    if (r.type === 'draw' || r.type === 'abort') {
      sound('call');
      haptic(40);
      return 1300;
    }
    if (r.type !== 'win' || !wins.length) return 0;
    const top = wins.reduce((a, w) => (tierOf(w.limit, w.yakuman) > tierOf(a.limit, a.yakuman) ? w : a));
    const tier = tierOf(top.limit, top.yakuman);
    const won = r.wins.find((w) => w.seat === top.seat);
    const yaku = (won && valueIn(won, r, at)?.yaku) ?? [];
    const names = tier === 3 ? (top.yakuman ? yaku : ['Kazoe yakuman']) : [];
    showCutin(wins.map((w) => game!.names[w.seat]).join(' & '), false, r.from === null ? 'tsumo' : 'ron', r.from === null ? undefined : game.names[r.from], {
      tier,
      turn: TURN[top.seat],
      names: wins.map((w) => game!.names[w.seat]!),
      hand: yaku.length ? handName(top.limit, yaku.map((name) => ({ name, han: 0 }))) : top.limit || `${top.han} han ${top.fu} fu`,
      ...(tier === 1 || tier === 2 ? { limit: top.limit } : {}),
      ...(tier === 3 ? { yakuman: { names, kanji: names.map((n) => YAKUMAN_KANJI[n] ?? '役満'), tiles: won?.hand ? tilesOf(won.hand) : [] } } : {}),
    });
    setTimeout(() => sound(tier === 3 ? 'yakuman' : tier ? 'limit' : 'win'), tier === 3 ? 60 : 200);
    return CUTIN_MS[tier] - 150;
  }
  /** point sticks slide from who pays to who is paid */
  let sticks: { id: number; from: number; to: number; i: number }[] = [];
  let stickId = 0;
  function pay(deltas: number[]) {
    const from = SEATS.filter((s) => deltas[s]! < 0), to = SEATS.filter((s) => deltas[s]! > 0);
    if (!from.length || !to.length) return;
    sticks = from.flatMap((f) => to.flatMap((t) => Array.from({ length: to.length > 1 ? 1 : Math.min(5, 1 + Math.floor(-deltas[f]! / 3000)) }, (_, i) => ({ id: ++stickId, from: f, to: t, i }))));
    sound('discard');
    setTimeout(() => (sticks = []), 1400);
  }
  function riichi(s: number) {
    if (!game) return;
    const on = !game.riichi.includes(s);
    game = { ...game, riichi: has(game.riichi, s) };
    if (on) showCutin(game.names[s]!, false, 'riichi', undefined, { turn: TURN[s] });
  }
  // what the cards show: the scores less the sticks laid, counting to each new value
  $: seen = held?.pos ?? now;
  $: laid = held?.riichi ?? game?.riichi ?? [];
  $: points = SEATS.map((s) => (seen?.scores[s] ?? 0) - (laid.includes(s) ? 1000 : 0));
  const count = tweened([0, 0, 0, 0], { duration: 0 });
  let counted = false;
  $: {
    void count.set(points, { duration: counted && !reducedMotion() ? 800 : 0, easing: cubicOut });
    counted = !!game;
  }
  const shownAt = (v: number, end: number) => (v === end ? end : Math.round(v / 100) * 100).toLocaleString();
  function win(seat: number, from: number | null) {
    cutin.set(null);
    menu = null;
    editing = { round: newRound('win', { from, riichi: game!.riichi, wins: [{ seat, han: 0, fu: 30, yakuman: 0 }] }), at: game!.rounds.length, how: 'new' };
  }
  function chombo(seat: number) {
    menu = null;
    add(newRound('chombo', { seat, riichi: game!.riichi }));
  }
  function startDraw(nagashi: number[] = []) {
    menu = null;
    last = null;
    draw = { tenpai: [...game!.riichi], nagashi };
  }
  function keep(round: Round) {
    if (!editing || !game) return;
    const { at, how } = editing;
    editing = null;
    if (how === 'new') return add(round);
    change([...game.rounds.slice(0, at), round, ...game.rounds.slice(how === 'edit' ? at + 1 : at)]);
  }
  /** what the last correction replaced */
  let before: Round[] | null = null;
  function change(list: Round[]) {
    last = null;
    before = game!.rounds;
    game = { ...game!, rounds: list };
  }
  function remove() {
    const { at } = editing!;
    editing = null;
    change(game!.rounds.filter((_, i) => i !== at));
  }
  const insert = () => (editing = { round: newRound('draw'), at: editing!.at, how: 'insert' });
  function closeRounds() {
    rounds = false;
    before = null;
    quiet = true;
    final = !!state?.over;
  }

  // ---- the four sides ----
  let W = 390, H = 844;
  /** how far a player's card reaches into the table */
  $: thick = Math.min(W, H) < 350 ? 96 : Math.min(150, Math.max(108, Math.min(W, H) * 0.19));
  $: across = Math.min(W - 12, thick * 2.9);
  $: along = Math.min(thick * 2.9, (W - across) / 2 >= thick ? H - 12 : H - 2 * thick - 20);
  /** a phone on its side: the middle is wide and low */
  $: flat = H - 2 * thick < 260;
  // you 0°, then around the table against the clock
  const TURN = [0, -90, 180, 90];
  $: centre = [[W / 2, H - thick / 2 - 6], [W - thick / 2 - 6, H / 2], [W / 2, thick / 2 + 6], [thick / 2 + 6, H / 2]] as const;
  $: place = [
    `left:${W / 2}px;top:${H - thick / 2 - 6}px`,
    `left:${W - thick / 2 - 6}px;top:${H / 2}px`,
    `left:${W / 2}px;top:${thick / 2 + 6}px`,
    `left:${thick / 2 + 6}px;top:${H / 2}px`,
  ];
  const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n).toLocaleString();
  $: others = menu === null ? [] : [1, 2, 3].map((i) => (menu! + i) % 4);
</script>

<svelte:window on:keydown={(e) => e.key === 'Escape' && (menu !== null ? (menu = null) : draw && (draw = null))} />

{#if !game || setup}
  <Setup
    game={setup === 'edit' || !game ? game : { ...game, rounds: [] }}
    fresh={setup !== 'edit'}
    back={!!game}
    on:start={(e) => ((game = e.detail), (setup = null), (rounds = false), (final = play(e.detail).over), (draw = null), (last = null), (before = null))}
    on:back={() => (setup = null)}
  />
{:else if editing}
  <RoundEditor {game} {...editing} on:save={(e) => keep(e.detail)} on:cancel={() => (editing = null)} on:remove={remove} on:insert={insert} />
{:else if rounds && state}
  <Rounds
    {game}
    {state}
    undo={!!before}
    on:open={(e) => (editing = { round: game?.rounds[e.detail] ?? newRound('draw'), at: e.detail, how: 'edit' })}
    on:adjust={() => (editing = { round: newRound('adjust'), at: game?.rounds.length ?? 0, how: 'new' })}
    on:undo={() => before && game && ((game = { ...game, rounds: before }), (before = null), (last = null))}
    on:setup={() => (setup = 'edit')}
    on:end={() => game && ((game = { ...game, ended: true }), (rounds = false), (quiet = false), (final = true))}
    on:close={closeRounds}
  />
{:else if final && state}
  <Final
    {game}
    {state}
    {quiet}
    on:rounds={() => ((final = false), (rounds = true))}
    on:on={() => game && ((game = { ...game, ended: false, goOn: game.goOn || play({ ...game, ended: false }).over }), (final = false))}
    on:new={() => (setup = 'new')}
  />
{:else if now && seen}
  <div class="board" inert={!!held || ending} bind:clientWidth={W} bind:clientHeight={H}>
    {#each SEATS as s}
      {@const wind = seatWind(s, seen.dealer)}
      {@const down = laid.includes(s)}
      {@const delta = shown?.[s] ?? 0}
      <div class="side" style="{place[s]};width:{s % 2 ? along : across}px;height:{thick}px;transform:translate(-50%,-50%) rotate({TURN[s]}deg);--t:{thick}px" data-seat={s}>
        {#if draw}
          <button class="slot say" class:on={draw.tenpai.includes(s)} aria-pressed={draw.tenpai.includes(s)} disabled={down} on:click={() => draw && (draw = { ...draw, tenpai: has(draw.tenpai, s) })}>
            {draw.tenpai.includes(s) ? 'Tenpai' : 'Noten'}{draw.nagashi.includes(s) ? ' · nagashi' : ''}
          </button>
        {:else}
          <button class="slot" class:laid={down} disabled={!down && game.rules.bust && (points[s] ?? 0) < 1000} aria-pressed={down} aria-label="Riichi, {game.names[s]}" on:click={() => riichi(s)}>
            {#if down}<i class="stick dep"></i>{:else}Riichi{/if}
          </button>
        {/if}
        <button class="card paper" disabled={!!draw} on:click={() => (menu = s)}>
          {#if wind === 27}<Seal text="東" size={thick * 0.43} slam />{:else}<span class="w" role="img" aria-label={windName(wind)}>{windKanji(wind)}</span>{/if}
          <span class="who">
            <b class="serif" class:beside={delta}>{game.names[s]}</b>
            <span class="pts serif" class:neg={(points[s] ?? 0) < 0}>{shownAt($count[s] ?? 0, points[s] ?? 0)}</span>
          </span>
          {#if delta}<em class:up={delta > 0}>{signed(delta)}</em>{/if}
        </button>
      </div>
    {/each}

    <div class="mid" class:flat style="max-width:{(W - across) / 2 >= thick ? across : W - 2 * thick - 24}px">
      {#if draw}
        <h1 class="serif">Draw</h1>
        <div class="acts">
        <button class="btn primary" on:click={() => ((add(newRound('draw', { ...draw, riichi: game?.riichi ?? [] }))), (draw = null))}>Save</button>
        {#if !draw.nagashi.length}<button class="btn quiet" on:click={() => ((add(newRound('abort', { riichi: game?.riichi ?? [] }))), (draw = null))}>Abortive</button>{/if}
        <button class="btn quiet" on:click={() => (draw = null)}>Cancel</button>
        </div>
      {:else}
        {#key `${seen.wind} ${seen.kyoku}`}<h1 class="serif" in:scale={{ start: 1.5, duration: reducedMotion() ? 0 : 420, easing: cubicOut }}>{windName(seen.wind)} {seen.kyoku}</h1>{/key}
        <div class="piles">
          <span class="pile" role="img" aria-label="{seen.honba} honba"><i class="stick honba"></i><b>{seen.honba}</b></span>
          <span class="pile" role="img" aria-label="{seen.sticks + laid.length} riichi sticks"><i class="stick dep"></i><b>{seen.sticks + laid.length}</b></span>
        </div>
        <div class="acts">
        <button class="btn quiet" on:click={() => startDraw()}>Draw</button>
        <button class="btn quiet" on:click={() => (rounds = true)}>Rounds</button>
        {#if last}<button class="btn quiet undo" on:click={() => ((game = last), (last = null))}>Undo</button>{/if}
        </div>
      {/if}
    </div>

    {#each sticks as k (k.id)}
      {@const [x, y] = centre[k.from] ?? [0, 0]}
      {@const [tx, ty] = centre[k.to] ?? [0, 0]}
      <i class="stick dep fly" style="left:{x}px;top:{y}px;--dx:{tx - x}px;--dy:{ty - y}px;--r:{TURN[k.from]}deg;animation-delay:{k.i * 80}ms"></i>
    {/each}
    {#if held || ending}
      <div class="hold">{#if held && ['draw', 'abort'].includes(game.rounds[game.rounds.length - 1]?.type ?? '')}<Seal text="流局" tone="sumi" size={Math.min(W, H) * 0.42} slam />{/if}</div>
    {/if}

    {#if menu !== null}
      <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
      <div class="veil" on:click|self={() => (menu = null)}>
        <div class="menu paper" role="dialog" aria-label={game.names[menu]} style="transform:rotate({TURN[menu]}deg)">
          <h2 class="serif">{game.names[menu]}</h2>
          <button on:click={() => win(menu ?? 0, null)}><b>Tsumo</b></button>
          {#each others as o}
            <button on:click={() => win(menu ?? 0, o)}><b>Ron</b><span class="k">{windKanji(seatWind(o, now.dealer))}</span><span class="n">{game.names[o]}</span></button>
          {/each}
          <div class="two">
            <button on:click={() => chombo(menu ?? 0)}>Chombo</button>
            <button on:click={() => startDraw([menu ?? 0])}>Nagashi</button>
          </div>
        </div>
      </div>
    {/if}
  </div>
{/if}

<style>
  .board {
    position: fixed;
    inset: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
    overflow: hidden;
    box-shadow: 0 0 0 60px var(--felt);
    background:
      url('/art/cloth.svg') 0 0 / 400px 400px,
      var(--felt);
    user-select: none;
    -webkit-user-select: none;
    touch-action: manipulation;
  }
  .side {
    position: absolute;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
  }
  .slot {
    flex: none;
    width: 58%;
    height: calc(var(--t) * 0.32);
    display: grid;
    place-items: center;
    padding: 0;
    border: 1px dashed #f4ecdc66;
    border-radius: 7px;
    background: none;
    color: #f4ecdcc8;
    font-size: 13px;
    font-weight: 600;
  }
  .slot:disabled:not(.say) {
    opacity: 0.4;
  }
  .slot.laid {
    border-color: transparent;
  }
  .slot.laid .stick {
    width: 100%;
    height: 11px;
  }
  .slot.laid .stick {
    animation: laid 0.4s cubic-bezier(0.3, 1.4, 0.5, 1) both;
  }
  /* pushed out from the player's side */
  @keyframes laid {
    from { transform: translateY(calc(var(--t) * 0.5)) rotate(-7deg); opacity: 0; }
  }
  .slot.say {
    border-style: solid;
    font-size: 15px;
  }
  .slot.say.on {
    background: var(--washi);
    color: var(--sumi);
  }
  .card {
    flex: 1;
    min-height: 0;
    width: 100%;
    display: flex;
    align-items: center;
    gap: calc(var(--t) * 0.12);
    padding: 0 calc(var(--t) * 0.13);
    border-radius: 12px;
    box-shadow: none;
    color: var(--text);
    text-align: left;
  }
  .card:disabled {
    cursor: default;
  }
  .w {
    width: calc(var(--t) * 0.43);
    flex: none;
    text-align: center;
    font-family: var(--brush);
    font-size: calc(var(--t) * 0.37);
    line-height: 1;
  }
  .who {
    flex: 1;
    min-width: 0;
    display: block;
  }
  .who b {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: calc(var(--t) * 0.15);
    line-height: 1.25;
  }
  /* room for what the last hand changed */
  .who b.beside {
    margin-right: calc(var(--t) * 0.9);
  }
  .pts {
    display: block;
    font-size: calc(var(--t) * 0.27);
    font-weight: 800;
    line-height: 1.1;
    color: var(--gold);
    font-variant-numeric: tabular-nums;
  }
  .pts.neg {
    color: var(--bad);
  }
  .card em {
    position: absolute;
    right: calc(var(--t) * 0.13);
    top: calc(var(--t) * 0.06);
    padding-left: 6px;
    background: var(--panel);
    font-style: normal;
    font-weight: 700;
    font-size: calc(var(--t) * 0.2);
    font-family: var(--serif);
    color: var(--bad);
    animation: pop 0.45s cubic-bezier(0.2, 1.4, 0.3, 1) both;
  }
  @keyframes pop {
    from { transform: scale(0.4); opacity: 0; }
  }
  .card em.up {
    color: var(--good);
  }

  .fly {
    position: absolute;
    z-index: 3;
    width: 62px;
    height: 9px;
    margin: -4px 0 0 -31px;
    pointer-events: none;
    opacity: 0;
    animation: fly 0.75s cubic-bezier(0.5, 0, 0.2, 1) both;
  }
  @keyframes fly {
    0% { transform: rotate(var(--r)); opacity: 0; }
    15% { opacity: 1; }
    85% { opacity: 1; }
    100% { transform: translate(var(--dx), var(--dy)) rotate(calc(var(--r) + 180deg)); opacity: 0; }
  }
  /* nothing to tap while the moment lasts */
  .hold {
    position: absolute;
    inset: 0;
    z-index: 4;
    display: grid;
    place-items: center;
  }
  @media (prefers-reduced-motion: reduce) {
    .slot.laid .stick,
    .card em { animation: none; }
  }

  /* ---- the middle ---- */
  .mid {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    width: 160px;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 9px;
    color: var(--washi);
    text-align: center;
  }
  .acts {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 9px;
  }
  .mid.flat {
    width: 100%;
    gap: 5px;
  }
  .flat .acts {
    flex-direction: row;
  }
  .flat .acts .btn {
    flex: 1;
  }
  .mid.flat .piles {
    margin: 0;
  }
  .mid.flat .undo {
    position: static;
  }
  h1 {
    margin: 0;
    font-size: 26px;
    font-weight: 800;
    white-space: nowrap;
  }
  .piles {
    display: flex;
    justify-content: center;
    flex-wrap: wrap;
    gap: 6px 14px;
    margin-bottom: 6px;
  }
  .pile {
    display: flex;
    align-items: center;
    gap: 6px;
    font-variant-numeric: tabular-nums;
  }
  .stick {
    position: relative;
    display: block;
    width: 38px;
    height: 8px;
    border-radius: 2px;
    background: #f4f1ea;
  }
  .stick.dep::before {
    content: '';
    position: absolute;
    left: 50%;
    top: 50%;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    transform: translate(-50%, -50%);
    background: #d9372b;
  }
  /* 100 points: eight dots, two rows */
  .stick.honba::before {
    content: '';
    position: absolute;
    left: 50%;
    top: 50%;
    width: 14px;
    height: 6px;
    transform: translate(-50%, -50%);
    background: radial-gradient(circle, #1d2a25 0 1px, transparent 1.3px) 0 0 / 3.5px 3px repeat;
  }
  .mid .btn {
    padding: 0 8px;
    min-height: 44px;
  }
  /* below the others, so that they don't move when it comes */
  .mid .undo {
    position: absolute;
    top: calc(100% + 9px);
    left: 0;
    right: 0;
  }
  .btn.quiet {
    background: none;
    border-color: #f4ecdc55;
    color: var(--washi);
    box-shadow: none;
  }

  /* ---- a player's menu, turned to them ---- */
  .veil {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: #0b1915b0;
    z-index: 5;
  }
  .menu {
    width: 284px;
    padding: 8px 12px 10px;
    border-radius: 14px;
    box-shadow: none;
  }
  .menu h2 {
    margin: 0 0 2px;
    text-align: center;
    font-size: 18px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .menu button {
    width: 100%;
    height: 46px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 8px;
    border: 0;
    border-top: 1px solid var(--line);
    background: none;
    color: var(--text);
    font-size: 16px;
    text-align: left;
  }
  .menu button b {
    font-family: var(--serif);
    font-weight: 800;
    font-size: 18px;
  }
  .menu .k {
    margin-left: auto;
    font-family: var(--brush);
    font-size: 20px;
    color: var(--muted);
  }
  .menu .n {
    width: 130px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .two {
    display: flex;
  }
  .two button {
    justify-content: center;
    color: var(--muted);
    font-size: 14px;
  }
  .two button + button {
    border-left: 1px solid var(--line);
  }
</style>
