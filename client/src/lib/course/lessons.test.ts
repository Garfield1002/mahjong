import { describe, it, expect } from 'vitest';
import { LESSONS } from './lessons';
import { LessonRun, kinds, buildWall, discardOf } from './runner';
import type { Action } from '@mahjong/engine';

/** play a lesson's table part with the lesson's own ideal moves; returns what happened */
function playThrough(id: string) {
  const l = LESSONS.find((x) => x.id === id)!;
  const run = new LessonRun(l);
  const said: string[] = [];
  for (let guard = 0; guard < 400; guard++) {
    if (run.over) break;
    const who = run.next();
    if (who === 'puppet') run.puppetMove();
    else if (who === 'you') {
      const b = run.current!;
      if (b.kind !== 'play') throw new Error('your move outside a play beat');
      said.push(b.say);
      const ok = run.act(b.ideal(run.view()));
      if (ok !== true) throw new Error(`lesson ${id}: the ideal move was refused: ${ok}`);
    } else if (run.paused) {
      said.push((run.current as { say: string }).say);
      run.resume();
    } else if (run.current?.kind === 'try') {
      // the app tour: you did what it asked
      said.push(run.current.say);
      run.tryDone();
    } else if (l.app && run.view().legal.some((a) => a.type !== 'pass')) {
      // ...and the app moves for you: the win chip, the armed pon, the queued 9m
      const v = run.view();
      const me = v.seats[0]!;
      const a =
        l.id === 'chips'
          ? // the chips: win, pass every call, throw every draw
            (v.legal.find((x) => x.type === 'ron') ?? v.legal.find((x) => x.type === 'pass') ?? ({ type: 'discard', seat: 0, tileId: me.drawnId! } as Action))
          : // the tour: the armed pon, the queued 9m
            (v.legal.find((x) => x.type === 'pon') ?? discardOf(v, kinds('9m')[0]!));
      run.auto(a);
    } else throw new Error(`lesson ${id} is stuck at beat ${run.beat} (${run.current?.kind})`);
  }
  return { run, said, state: run.eng.getState() };
}

const tableLessons = LESSONS.filter((l) => l.deal);

describe('course: tile notation', () => {
  it('reads suits and honours', () => {
    expect(kinds('123m 9p 1s 1z 7z')).toEqual([0, 1, 2, 17, 18, 27, 33]);
    expect(() => kinds('12')).toThrow();
  });
  it('fills the other hands without ever using more than four of a tile', () => {
    for (const l of tableLessons) expect(() => buildWall(l.deal!), l.id).not.toThrow();
  });
});

describe('course: every lesson plays through on its ideal moves', () => {
  for (const l of tableLessons) {
    it(l.id, () => {
      const { run } = playThrough(l.id);
      // every table beat used, and the next beat (if any) is a closing card
      // (a silent watch that waits for the hand's end counts as used)
      const left = l.beats.slice(run.beat).filter((b) => !(b.kind === 'watch' && !b.say));
      expect(left.every((b) => b.kind === 'card' || b.kind === 'quiz')).toBe(true);
    });
  }

  it('the winning lessons end in the win they teach', () => {
    const win = (id: string) => playThrough(id).state.lastResult;
    expect(win('hand')?.wins[0]).toMatchObject({ seat: 0, tsumo: true });
    expect(win('discard')?.wins[0]).toMatchObject({ seat: 0, from: 2, tsumo: false });
    expect(win('discard')?.wins[0]!.score.yaku.map((y) => y.name)).toContain('Tanyao');
    expect(win('yaku')?.wins[0]!.score.yaku.map((y) => y.name)).toEqual(['Menzen tsumo']);
    expect(win('calls')?.wins[0]).toMatchObject({ seat: 0, from: 1, tsumo: false });
    expect(win('riichi')?.wins[0]!.score.yaku.map((y) => y.name)).toEqual(['Riichi', 'Ura dora']);
    expect(win('furiten')?.wins[0]!.score.yaku.map((y) => y.name)).toEqual(expect.arrayContaining(['Riichi', 'Menzen tsumo']));
    expect(win('furiten')?.wins[0]).toMatchObject({ seat: 0, tsumo: true });
    // the app tour: a ron on Ken's 3 of bamboo, on a green dragon pon
    expect(win('app')?.wins[0]).toMatchObject({ seat: 0, from: 2, tsumo: false });
    expect(win('app')?.wins[0]!.score.yaku.map((y) => y.name).join()).toMatch(/Hatsu|green/i);
    // the chips: the win chip rons Mika's white dragon, seven pairs
    expect(win('chips')?.wins[0]).toMatchObject({ seat: 0, from: 1, tsumo: false });
    expect(win('chips')?.wins[0]!.score.yaku.map((y) => y.name).join()).toMatch(/Chiitoi|pairs/i);
  });

  it('the defense lesson: Aya is in riichi and never dealt into', () => {
    const { state } = playThrough('defense');
    expect(state.phase).toBe('playing');
    expect(state.hand.riichi[3]).toBe(true);
  });
});

describe('course: wrong moves are explained, not played', () => {
  it('a wrong discard gets the coach, and the table does not move', () => {
    const run = new LessonRun(LESSONS.find((l) => l.id === 'hand')!);
    const v = run.view();
    const keep = v.seats[0]!.hand!.find((t) => t.kind === 0)!; // the 1 of characters, part of a run
    const before = run.eng.getState().hand.discards[0]!.length;
    const ok = run.act({ type: 'discard', seat: 0, tileId: keep.id } as Action);
    expect(typeof ok).toBe('string');
    expect(run.eng.getState().hand.discards[0]!.length).toBe(before);
  });

  it('riichi needs the riichi flag', () => {
    const run = new LessonRun(LESSONS.find((l) => l.id === 'riichi')!);
    const south = run.view().seats[0]!.hand!.find((t) => t.kind === 28)!;
    expect(run.act({ type: 'discard', seat: 0, tileId: south.id })).toBe(true);
    while (run.next() === 'puppet') run.puppetMove();
    const white = run.view().seats[0]!.hand!.find((t) => t.kind === 31)!;
    expect(run.act({ type: 'discard', seat: 0, tileId: white.id })).toMatch(/Riichi first/);
    expect(run.act({ type: 'discard', seat: 0, tileId: white.id, riichi: true })).toBe(true);
  });

  it('the furiten lesson refuses the ron it asks you to let go', () => {
    const run = new LessonRun(LESSONS.find((l) => l.id === 'furiten')!);
    const disc = (k: number, riichi = false) => run.act({ type: 'discard', seat: 0, tileId: run.view().seats[0]!.hand!.find((t) => t.kind === k)!.id, ...(riichi ? { riichi } : {}) });
    expect(disc(28)).toBe(true); // the South wind
    while (run.next() === 'puppet') run.puppetMove();
    expect(disc(32, true)).toBe(true); // riichi on the green dragon
    while (run.next() === 'puppet') run.puppetMove();
    expect(run.view().legal.some((a) => a.type === 'ron')).toBe(true);
    expect(run.act({ type: 'ron', seat: 0 })).toMatch(/Pass/);
  });
});
