<script lang="ts">
  /**
   * The coach at a table (the practice game, a learning table): a compact
   * panel over the top of the mat.
   *  1. the plan: posture · route (its yaku opens a card) · dora; tap it for
   *     the reasons
   *  2. + Tactics: the move, in one line (why? opens the long reason); tap
   *     another tile to ask why not that one
   *  3. a plan change, the word on your last move (✗ / ✓), a new yaku, or a
   *     rule tip
   * + Tactics also groups your hand: the sets and partial sets it reads in
   * the tiles it would keep (coach groups don't lock tiles; edit one and it's
   * yours).
   * The 師 seal cycles how much: the seal alone in the corner, Strategy,
   * Strategy + Tactics (H too). Until your first move in a hand, the plan's
   * sentence shows, so a new hand opens with the coach saying what it's for.
   */
  import { onDestroy } from 'svelte';
  import { get } from 'svelte/store';
  import Tile from './Tile.svelte';
  import { coachMode, coachTally, cycleCoach, markYakuSeen, yakuCard, yakuSeen } from '../lib/ui';
  import { clearCoachGroups, groups, setCoachGroups, spotKind } from '../lib/groups';
  import { YAKU_CARDS } from '../lib/course/yakuCards';
  import { Coach, shapeGroups, type Move, type Plan, type Verdict } from '../lib/course/strategy';
  import type { Action, PlayerView } from '@mahjong/engine';

  export let view: PlayerView;
  /** a rule tip from the practice game (shown even with the coach off) */
  export let note = '';
  export let onNote: (() => void) | null = null;

  const coach = new Coach();
  let plan: Plan | null = null;
  let change: string | null = null;
  let verdict: Verdict | null = null;
  function refresh() {
    plan = coach.plan;
    change = coach.change;
    verdict = coach.verdict;
  }
  $: on = $coachMode !== 'off';
  $: if (on && view.phase === 'playing') coach.update(view), refresh();
  $: if (!on) plan = null;

  $: yourMove = view.phase === 'playing' && view.legal.length > 0;
  let move: Move | null = null;
  $: move = $coachMode === 'tactics' && yourMove && plan ? coach.move(view, $spotKind) : null;

  // a yaku met for the first time on this device: one line on it
  let intro = '';
  $: if (plan?.route.yaku && !yakuSeen(plan.route.yaku)) {
    const y = plan.route.yaku;
    markYakuSeen(y);
    intro = `New yaku: ${y}. ${YAKU_CARDS[y]?.how ?? ''}`;
  }

  // the hand's notes go to the result card
  $: coachTally.set(on && view.phase === 'hand_end' && (coach.tally.off.length || coach.tally.good) ? { ...coach.tally } : null);
  onDestroy(() => coachTally.set(null));

  let details = false;
  let open = false;
  /** the hand you've made a move in: before that, the plan's sentence shows */
  let movedIn = '';
  $: handNow = `${view.roundWind}|${view.kyoku}|${view.honba}`;
  $: opening = movedIn !== handNow;
  $: decision = `${view.turn}|${view.sub}|${view.wallRemaining}|${view.legal.length}`;
  $: decision, (open = false);

  // + Tactics groups the hand for you: the sets and partial sets in the tiles
  // the coach would keep (your own groups stay as they are)
  let groupedAt = '';
  $: tactics = $coachMode === 'tactics';
  $: if (!tactics) clearCoachGroups(), (groupedAt = '');
  $: if (tactics && plan && yourMove) regroup(decision);
  function regroup(at: string) {
    if (at === groupedAt || !view.legal.some((a) => a.type === 'discard')) return;
    groupedAt = at;
    const throwKind = coach.move(view, null)?.kind;
    const me = view.seats.find((s) => s.seat === view.you);
    if (throwKind == null || !me?.hand) return;
    const mine = new Set(get(groups).flatMap((g) => (g.coach ? [] : g.tiles)));
    const free = me.hand.filter((t) => !mine.has(t.id));
    // the tile to throw stays out of the groups (the drawn one, if it's that kind)
    const out = free.find((t) => t.kind === throwKind && t.id === me.drawnId) ?? free.find((t) => t.kind === throwKind);
    const keep = free.filter((t) => t !== out);
    setCoachGroups(shapeGroups(keep.map((t) => t.kind), 4 - me.melds.length, plan?.route.key === 'chiitoi'), keep);
  }
  onDestroy(clearCoachGroups);

  /** call with each move you make, before it is sent */
  export function judgeAct(a: Action): void {
    if (!on) return;
    coach.judge(view, a);
    movedIn = handNow;
    intro = '';
    refresh();
  }

  function key(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.closest?.('input, textarea') || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (e.key.toLowerCase() === 'h') cycleCoach(), e.preventDefault();
  }
</script>

<svelte:window on:keydown={key} />
{#if view.phase === 'playing' && (on || note)}
  <div class="cp" class:off={!on} role="status">
    {#if on}<div class="head">
      <button class="k" aria-label="coach: {$coachMode === 'tactics' ? 'strategy and tactics' : 'strategy'}; tap for {$coachMode === 'tactics' ? 'the seal only' : 'tactics too'}" on:click={cycleCoach}>師</button>
      {#if plan}
        <button class="title" aria-expanded={details} on:click={() => (details = !details)}>
          {#if plan.label}<span class="pos {plan.posture}">{plan.label}</span>{/if}
          <span class="route" class:struck={plan.posture === 'fold'}>{plan.route.title}</span>
        </button>
        {#if plan.route.yaku && plan.posture !== 'fold'}
          <button class="yk" on:click={() => yakuCard.set(plan?.route.yaku ?? null)}>{plan.route.yaku}</button>
        {/if}
        {#if plan.route.extras.length && plan.posture !== 'fold'}<span class="ex">+ {plan.route.extras.map((e) => e.replace(/^Yakuhai.*/, 'Yakuhai')).join(' + ')}</span>{/if}
        {#if plan.dora}<span class="dora">{plan.dora} dora</span>{/if}
      {/if}
    </div>{/if}
    {#if plan && (details || (opening && !change && !intro))}
      <p class="reason">{plan.why ? `${plan.why} ` : ''}{plan.posture === 'fold' ? '' : plan.route.line}</p>
    {/if}
    {#if on}
      {#if move}
        <div class="move">
          <b>{move.act}</b>
          {#if move.kind != null}<span class="t"><Tile kind={move.kind} size={18} /></span>{/if}
          <span class="why">{move.why}</span>
          {#if move.more}<button class="more" aria-expanded={open} on:click={() => (open = !open)}>{open ? 'less' : 'why?'}</button>{/if}
        </div>
        {#if open && move.more}<p class="long">{move.more}</p>{/if}
      {/if}
      {#if on && change}<p class="change">{change}</p>{/if}
      {#if on && verdict}<p class="verdict" class:good={verdict.good}><span aria-hidden="true">{verdict.good ? '✓' : '✗'}</span> {verdict.text}</p>{/if}
      {#if on && intro}<p class="intro">{intro}</p>{/if}
    {/if}
    {#if note}
      <p class="note">{note}{#if onNote}<button class="x" aria-label="dismiss" on:click={onNote}>×</button>{/if}</p>
    {/if}
  </div>
{/if}
{#if view.phase === 'playing' && !on}
  <!-- the coach, folded to its seal: a tap brings the strategy back -->
  <button class="seal" aria-label="coach: off; tap for strategy" on:click={cycleCoach}>師</button>
{/if}

<style>
  .cp {
    position: fixed;
    z-index: 35;
    top: calc(var(--board-top, 0px) + 6px);
    left: calc(var(--board-left, 0px) + 6px);
    /* room on the right for the practice game's close button */
    width: min(calc(var(--board-w, 100vw) - 52px), 440px);
    padding: 5px 8px 6px;
    border-radius: 8px;
    background: #f2e8d4;
    color: #17130f;
    border-left: 4px solid #2f6b5a;
    box-shadow: 0 6px 18px #0008;
    font-size: 12.5px;
    line-height: 1.3;
  }
  .cp.off {
    /* a rule tip with the coach off: beside the seal */
    left: calc(var(--board-left, 0px) + 50px);
    width: min(calc(var(--board-w, 100vw) - 100px), 400px);
    border-left-color: #a77b2c;
  }
  .seal {
    position: fixed;
    z-index: 35;
    top: calc(var(--board-top, 0px) + 6px);
    left: calc(var(--board-left, 0px) + 6px);
    width: 36px;
    height: 36px;
    border-radius: 8px;
    border: 0;
    background: #f2e8d4;
    box-shadow: inset 0 0 0 1.5px #2f6b5a, 0 6px 16px #0008;
    font-family: var(--brush);
    font-size: 20px;
    line-height: 1;
    color: #2f6b5a;
    cursor: pointer;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .k {
    font-family: var(--brush);
    font-size: 17px;
    line-height: 1;
    color: #2f6b5a;
    flex: none;
    border: 0;
    border-radius: 5px;
    background: #2f6b5a1a;
    padding: 2px 4px;
  }
  button {
    font: inherit;
    cursor: pointer;
  }
  .title {
    display: inline-flex;
    align-items: baseline;
    gap: 5px;
    min-width: 0;
    border: 0;
    background: none;
    padding: 0;
    color: inherit;
    text-align: left;
  }
  .route {
    font-weight: 800;
    font-size: 13.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .route.struck {
    text-decoration: line-through;
    opacity: 0.55;
  }
  .pos {
    flex: none;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.4px;
    text-transform: uppercase;
    padding: 1px 5px;
    border-radius: 4px;
    color: #fff6ea;
    background: #2f6b5a;
  }
  .pos.fold {
    background: var(--shu);
  }
  .pos.careful {
    background: #a77b2c;
  }
  .pos.riichi {
    background: #3d352a;
  }
  .yk {
    flex: none;
    border: 0;
    background: none;
    padding: 0;
    font-size: 11px;
    font-weight: 700;
    color: #a77b2c;
    text-decoration: underline dotted;
    text-underline-offset: 2px;
  }
  .ex {
    font-size: 10.5px;
    color: #6b6151;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }
  .dora {
    flex: none;
    font-size: 11px;
    font-weight: 700;
    color: var(--shu);
  }
  p {
    margin: 4px 0 0;
  }
  .reason {
    color: #3d352a;
  }
  .move {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-top: 4px;
  }
  .move b {
    color: #2f6b5a;
    white-space: nowrap;
  }
  .t {
    display: inline-flex;
    flex: none;
  }
  .why {
    flex: 1;
    min-width: 0;
  }
  .more {
    flex: none;
    border: 0;
    background: none;
    padding: 0 2px;
    font-size: 11.5px;
    font-weight: 700;
    color: #2f6b5a;
    text-decoration: underline;
  }
  .long {
    font-size: 12px;
    color: #3d352a;
  }
  .change {
    color: #1f4f7a;
    font-weight: 600;
  }
  .verdict {
    color: #9c2f1c;
    font-weight: 600;
  }
  .verdict.good {
    color: #2f6b5a;
  }
  .verdict span {
    font-weight: 800;
  }
  .intro {
    color: #6b4f1a;
  }
  .note {
    color: #6b4f1a;
    display: flex;
    gap: 6px;
    align-items: flex-start;
  }
  .note .x {
    margin-left: auto;
    border: 0;
    background: none;
    color: #6b6151;
    font-size: 15px;
    line-height: 1;
  }
</style>
