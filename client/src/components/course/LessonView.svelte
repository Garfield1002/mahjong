<script lang="ts">
  /**
   * One lesson: its opening cards, the hand at the table (if it has one), then
   * its closing cards. At the table the others move on their own, a beat
   * apart; the coach says what to do and explains a refused move.
   */
  import { onDestroy } from 'svelte';
  import Table from '../Table.svelte';
  import ReadCard from './ReadCard.svelte';
  import Coach from './Coach.svelte';
  import { LessonRun, spotOf, atTable as isTableBeat, type Lesson, type Ui } from '../../lib/course/runner';
  import { LESSONS } from '../../lib/course/lessons';
  import { spotKind, groups, activeGroup, blockedDiscard } from '../../lib/groups';
  import { auto, queuedDiscard, premoveCanceled, autoPlayLocal, resetAutoPlay } from '../../lib/auto';
  import { handOrder, resetOrder } from '../../lib/hand';
  import { soundOn } from '../../lib/sound';
  import { showReact } from '../../lib/net';
  import { showTableEvents, paceAfter } from '../../lib/course/feel';
  import type { Action, PlayerView } from '@mahjong/engine';

  export let lesson: Lesson;
  export let onDone: () => void;
  export let onClose: () => void;

  const PUPPET_MS = 650;
  // furiten is shown once its lesson teaches it (and in the app tour, after the course)
  const furitenMark = lesson.app || LESSONS.findIndex((l) => l.id === lesson.id) >= LESSONS.findIndex((l) => l.id === 'furiten');

  const firstTable = lesson.beats.findIndex(isTableBeat);
  /** the beat being shown when reading (before or after the table) */
  let idx = 0;
  let run: LessonRun | null = null;
  let view: PlayerView | null = null;
  let atTable = false;
  let nope = '';
  let after = '';
  let refusals = 0;
  /** run.paused, copied out on every move (Svelte can't see a field change inside the run) */
  let paused = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** the app tour: reacts you've sent */
  let reactsSent = 0;
  let pumping = false;

  $: beat = lesson.beats[idx];
  $: reading = !atTable && beat && (beat.kind === 'card' || beat.kind === 'quiz') ? beat : null;
  $: readable = lesson.beats.filter((b) => b.kind === 'card' || b.kind === 'quiz').length;
  $: readIdx = lesson.beats.slice(0, idx).filter((b) => b.kind === 'card' || b.kind === 'quiz').length;

  function nextCard() {
    idx++;
    if (idx === firstTable && lesson.deal) startTable();
    else if (idx >= lesson.beats.length) finish();
  }

  function startTable() {
    run = new LessonRun(lesson);
    atTable = true;
    view = run.view();
    pump();
  }

  /** move the table along: puppets play, a beat apart, until it's you or a pause */
  function pump() {
    if (!run) return;
    if (timer) clearTimeout(timer);
    timer = null;
    view = run.view();
    paused = run.paused;
    // the app tour: what the app does for you (a premove, an armed call, a
    // chip) happens first, as it would online
    if (lesson.app && view.phase === 'playing' && !paused) {
      let fired: Action | null = null;
      autoPlayLocal(view, (a) => (fired = a));
      const a = fired as Action | null;
      const b = run.current;
      if (a && b?.kind === 'play') {
        // a step that wants a move of yours: the app may make it for you (a
        // queued tile the step asks for), but not another one
        if (b.expect(a, view) === true) return act(a);
        queuedDiscard.set([]);
      } else if (a) {
        run.auto(a);
        showTableEvents(run.lastEvents);
        return pump();
      }
    }
    const b = run.current;
    const lit = b && (b.kind === 'try' || ((b.kind === 'play' || b.kind === 'watch') && (run.paused || run.next() === 'you'))) ? spotOf(b.spot, view) : null;
    pumping = true;
    spotKind.set(lit);
    pumping = false;
    if (run.over) {
      // the hand ended: the result card shows; its Next goes on. A lesson that
      // stops mid-hand moves on after a moment
      if (view.phase === 'playing') timer = setTimeout(leaveTable, 900);
      return;
    }
    if (run.next() === 'puppet') {
      // the others answer a discard at once, as bots do in a real game: so a
      // riichi is announced the moment its tile lands, not a beat later
      const answer = run.eng.getState().hand.sub === 'claim';
      timer = setTimeout(() => {
        if (!run) return;
        run.puppetMove();
        showTableEvents(run.lastEvents);
        pump();
      }, paceAfter(answer ? 0 : PUPPET_MS));
    }
  }

  function act(a: Action) {
    if (!run) return;
    const ok = run.act(a);
    if (typeof ok === 'string') {
      nope = ok;
      refusals++;
      // the taps cleared the lit tile: light it again
      const b = run.current;
      const k = (b?.kind === 'play' || b?.kind === 'try') && view ? spotOf(b.spot, view) : null;
      if (k != null) setTimeout(() => spotKind.set(k), 0);
      return;
    }
    nope = '';
    const done = lesson.beats[run.beat - 1];
    after = done?.kind === 'play' && done.after ? done.after : '';
    showTableEvents(run.lastEvents);
    pump();
  }

  function resume() {
    run?.resume();
    after = '';
    pump();
  }

  function leaveTable() {
    if (!run) return;
    atTable = false;
    spotKind.set(null);
    // on to the next card (a table beat the hand's end made moot is skipped)
    idx = run.beat;
    while (idx < lesson.beats.length && isTableBeat(lesson.beats[idx]!)) idx++;
    run = null;
    if (idx >= lesson.beats.length) finish();
  }

  function finish() {
    spotKind.set(null);
    onDone();
  }

  // ---- the app tour: a `try` beat waits for you to use the app ----
  function ui(): Ui {
    return {
      lit: $spotKind,
      groups: $groups,
      queued: $queuedDiscard,
      auto: $auto,
      reacts: reactsSent,
      editing: $activeGroup != null,
      refused,
      canceled: $premoveCanceled != null,
      ordered: $handOrder != null,
      sound: $soundOn,
    };
  }
  // a grouped tile refused: count each refusal (the store clears itself)
  let refused = 0;
  $: if ($blockedDiscard != null) refused++;
  function checkTry() {
    if (!run || !view || pumping) return;
    const b = run.current;
    if (b?.kind !== 'try') return;
    const r = b.done(ui(), view);
    if (r === true) {
      nope = '';
      run.tryDone();
      pump();
    } else if (typeof r === 'string') nope = r;
  }
  $: if (lesson.app) ($spotKind, $groups, $queuedDiscard, $auto, reactsSent, $activeGroup, refused, $premoveCanceled, $handOrder, $soundOn), checkTry();

  function onReact(r: number): boolean {
    if (!run) return false;
    showReact(0, r);
    reactsSent++;
    // somebody answers the first one
    if (reactsSent === 1) setTimeout(() => showReact(1, 1), 1200);
    return true;
  }

  if (lesson.app) resetAutoPlay(), resetOrder();
  onDestroy(() => {
    if (timer) clearTimeout(timer);
    spotKind.set(null);
    if (lesson.app) resetAutoPlay(), resetOrder();
  });

  $: coachText = (() => {
    if (!run || !view || view.phase !== 'playing') return '';
    if (nope) return nope;
    const b = run.current;
    if (paused && b?.kind === 'watch') return b.say;
    if (b?.kind === 'try') return b.say;
    if (b?.kind === 'play' && run.next() === 'you') return b.say;
    return after;
  })();
</script>

{#if reading}
  <ReadCard beat={reading} lesson={lesson.title} step={readIdx} steps={readable} onNext={nextCard} {onClose} />
{:else if atTable && view}
  <Table {view} onAct={act} onNext={leaveTable} onNewGame={leaveTable} coach simple={!lesson.app} {furitenMark} {refusals} onReact={lesson.app ? onReact : null} />
  {#if coachText}
    <Coach
      text={coachText}
      tone={nope ? 'nope' : 'say'}
      onNext={paused ? resume : null}
    />
  {/if}
  <button class="leave" on:click={onClose} aria-label="back to the lessons">×</button>
{/if}

<style>
  .leave {
    position: fixed;
    z-index: 36;
    top: calc(var(--board-top, 0px) - 2px);
    right: max(6px, calc(100vw - var(--board-left, 0px) - var(--board-w, 100vw) - 2px));
    width: 30px;
    height: 30px;
    border-radius: 50%;
    border: 0;
    background: #17130fcc;
    color: #f2e8d4;
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
  }
</style>
