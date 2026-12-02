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
   * ⚙ picks how much (Off / Strategy / + Tactics; H cycles), ▴ folds it to
   * the plan line.
   */
  import { onDestroy } from 'svelte';
  import Tile from './Tile.svelte';
  import { coachMode, coachTally, cycleCoach, markYakuSeen, yakuCard, yakuSeen, type CoachMode } from '../lib/ui';
  import { spotKind } from '../lib/groups';
  import { YAKU_CARDS } from '../lib/course/yakuCards';
  import { Coach, type Move, type Plan, type Verdict } from '../lib/course/strategy';
  import type { Action, PlayerView } from '@mahjong/engine';

  export let view: PlayerView;
  /** a rule tip from the practice game (shown even with the coach off) */
  export let note = '';
  export let onNote: (() => void) | null = null;

  const MODES: [CoachMode, string][] = [
    ['off', 'Off'],
    ['strategy', 'Strategy'],
    ['tactics', '+ Tactics'],
  ];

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
  let small = false;
  let menu = false;
  let open = false;
  $: decision = `${view.turn}|${view.sub}|${view.wallRemaining}|${view.legal.length}`;
  $: decision, (open = false);

  /** call with each move you make, before it is sent */
  export function judgeAct(a: Action): void {
    if (!on) return;
    coach.judge(view, a);
    intro = '';
    refresh();
  }

  function key(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.closest?.('input, textarea') || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (e.key.toLowerCase() === 'h') cycleCoach(), e.preventDefault();
  }
  const pick = (m: CoachMode) => (coachMode.set(m), (menu = false));
</script>

<svelte:window on:keydown={key} />
{#if view.phase === 'playing' && (on || note)}
  <div class="cp" class:off={!on} role="status">
    <div class="head">
      <span class="k" aria-hidden="true">師</span>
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
      <span class="tools">
        {#if on}<button class="ic" aria-label={small ? 'show more' : 'fold'} on:click={() => (small = !small)}>{small ? '▾' : '▴'}</button>{/if}
        <button class="ic" aria-label="coach settings" aria-expanded={menu} on:click={() => (menu = !menu)}>⚙</button>
      </span>
    </div>
    {#if menu}
      <div class="seg" role="radiogroup" aria-label="coach">
        {#each MODES as [m, label]}
          <button role="radio" aria-checked={$coachMode === m} class:on={$coachMode === m} on:click={() => pick(m)}>{label}</button>
        {/each}
      </div>
    {/if}
    {#if plan && details}
      <p class="reason">{plan.why ? `${plan.why} ` : ''}{plan.posture === 'fold' ? '' : plan.route.line}</p>
    {/if}
    {#if !small}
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
{:else if view.phase === 'playing'}
  <button class="cp pill" aria-label="coach settings" on:click={() => coachMode.set('strategy')}>師 <span>Coach</span></button>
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
    border-left-color: #a77b2c;
  }
  .pill {
    width: auto;
    border: 0;
    font: inherit;
    font-family: var(--brush);
    font-size: 15px;
    color: #2f6b5a;
    cursor: pointer;
    padding: 4px 10px;
  }
  .pill span {
    font-family: system-ui, sans-serif;
    font-size: 11px;
    font-weight: 700;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .k {
    font-family: var(--brush);
    font-size: 16px;
    line-height: 1;
    color: #2f6b5a;
    flex: none;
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
  .tools {
    margin-left: auto;
    display: flex;
    gap: 2px;
    flex: none;
  }
  .ic {
    border: 0;
    background: none;
    color: #6b6151;
    font-size: 13px;
    padding: 0 4px;
    line-height: 1;
  }
  .seg {
    display: inline-flex;
    margin-top: 5px;
    border-radius: 6px;
    box-shadow: inset 0 0 0 1px #2f6b5a66;
    overflow: hidden;
  }
  .seg button {
    border: 0;
    background: none;
    padding: 3px 9px;
    font-size: 11px;
    font-weight: 700;
    color: #2f6b5a;
    white-space: nowrap;
  }
  .seg button.on {
    background: #2f6b5a;
    color: #fff6ea;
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
