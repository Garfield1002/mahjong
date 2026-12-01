// Round trip: bots play full games, we export each as an mjai log, and the
// independent corpus replayer (its own state reconstruction) re-scores every
// win from the log. Every win must agree on han, fu and points.
import { describe, it, expect } from 'vitest';
import { GameEngine, chooseBotAction, toMjaiLog, type Action, type RuleConfig } from '@mahjong/engine';
import { replayGame } from './replay.js';

function playBotGame(seed: string, rules: Partial<RuleConfig> = {}): Action[] {
  const eng = GameEngine.newGame(seed, rules);
  const log: Action[] = [];
  for (let n = 0; n < 6000; n++) {
    const s = eng.getState();
    if (s.phase === 'game_end') return log;
    let a: Action | null;
    if (s.phase === 'hand_end') a = { type: 'advance' };
    else {
      const seat = s.hand.sub === 'claim' ? eng.pendingClaimants()[0]! : s.hand.turn;
      a = chooseBotAction(eng.publicView(seat));
    }
    eng.apply(a!);
    log.push(a!);
  }
  throw new Error('game did not finish');
}

describe('mjai export', () => {
  it('round-trips: every exported win re-scores identically from the log', () => {
    let wins = 0;
    for (let g = 0; g < 12; g++) {
      const seed = `mjai-${g}`;
      const events = toMjaiLog(seed, {}, playBotGame(seed));
      expect(events[0]!.type).toBe('start_game');
      expect(events.at(-1)!.type).toBe('end_game');
      for (const c of replayGame(events as any)) {
        wins++;
        expect(c.fuHanMatch, `${seed} ${c.kyoku}: ${c.notes.join('; ')}`).toBe(true);
        expect(c.pointsMatch, `${seed} ${c.kyoku}: ${c.notes.join('; ')}`).toBe(true);
      }
    }
    expect(wins).toBeGreaterThan(50);
  });
});

import { replayThroughEngine, inferRules } from './engine-replay.js';

describe('mjai import: a whole log replayed through the engine', () => {
  it('every exported game replays move by move with identical results', () => {
    for (let g = 0; g < 8; g++) {
      const seed = `imp-${g}`;
      const events = toMjaiLog(seed, {}, playBotGame(seed));
      const hands = replayThroughEngine(events as any);
      const bad = hands.filter((h) => !h.ok);
      expect(bad.map((h) => `${seed} ${h.label}: ${h.notes.join('; ')}`)).toEqual([]);
      expect(hands.length).toBe(events.filter((e) => e.type === 'start_kyoku').length);
    }
  });
});

describe('mjai import: robust to other converters, strict about tampering', () => {
  const failures = (events: any[]) => replayThroughEngine(events).filter((h) => !h.ok);
  const base = toMjaiLog('rob-1', {}, playBotGame('rob-1')) as any[];
  const copy = () => base.map((e) => ({ ...e }));

  it('infers the rules (no red fives) and replays an East-only game', () => {
    const t = toMjaiLog('t1', { length: 'tonpuusen', aka: 0 }, playBotGame('t1', { length: 'tonpuusen', aka: 0 })) as any[];
    expect(inferRules(t).aka).toBe(0);
    expect(inferRules(base)).toEqual({ aka: 1, length: 'hanchan' });
    // an East-only log replays fine as a hanchan: only the match's end differs
    expect(failures(t)).toEqual([]);
  });

  it('logs without tsumogiri flags replay', () => {
    expect(failures(base.map(({ tsumogiri, ...e }) => e))).toEqual([]);
  });

  it('nine-terminal aborts are recognised without a reason (libriichi logs)', () => {
    let found = 0;
    for (let g = 0; g < 80 && found < 1; g++) {
      const ev = toMjaiLog(`k${g}`, {}, playBotGame(`k${g}`)) as any[];
      if (!ev.some((e) => e.type === 'ryukyoku' && e.reason === 'kyushukyuhai')) continue;
      found++;
      expect(failures(ev.map((e) => (e.type === 'ryukyoku' && e.reason === 'kyushukyuhai' ? { ...e, reason: undefined } : e)))).toEqual([]);
    }
    expect(found).toBe(1);
  });

  it('catches tampered start scores, riichi sticks and win payments', () => {
    const a = copy();
    a[a.findIndex((e, i) => e.type === 'start_kyoku' && i > 5)].scores = [99999, 0, 0, 1];
    expect(failures(a).length).toBeGreaterThan(0);
    const b = copy();
    b[b.findIndex((e, i) => e.type === 'start_kyoku' && i > 5)].kyotaku = 3;
    expect(failures(b).length).toBeGreaterThan(0);
    const c = copy();
    const hi = c.findIndex((e) => e.type === 'hora');
    c[hi].deltas = c[hi].deltas.map((d: number, i: number) => (i === 0 ? d + 100 : i === 1 ? d - 100 : d));
    expect(failures(c).length).toBeGreaterThan(0);
  });

  it("catches a kan dora shown at the wrong time", () => {
    // find a game with an open kan whose dora turns over with the next discard
    for (let g = 0; g < 80; g++) {
      const ev = toMjaiLog(`d${g}`, {}, playBotGame(`d${g}`)) as any[];
      // as Tenhou logs it: kan, replacement draw, dora, discard
      const di = ev.findIndex((e, i) => e.type === 'dora' && ev[i + 1]?.type === 'dahai' && ev[i - 1]?.type === 'tsumo');
      if (di < 0) continue;
      const types: string[] = ev.slice(0, di).map((e) => e.type);
      const kan = Math.max(types.lastIndexOf('daiminkan'), types.lastIndexOf('kakan'));
      const moved = ev.slice();
      const [d] = moved.splice(di, 1);
      moved.splice(kan + 1, 0, d); // right after the kan, before the replacement draw
      expect(failures(ev)).toEqual([]);
      expect(failures(moved).length).toBeGreaterThan(0);
      return;
    }
    throw new Error('no open kan found');
  });
});

describe('mjai: games on scripted walls', () => {
  it('a triple-ron abort exports and imports back', async () => {
    const { Wall, parseHand } = await import('@mahjong/engine');
    const T = (s: string) => parseHand(s).tiles.map((kind) => ({ kind, red: false }));
    const script = { hands: ['111z222z333z4z99m1p', '123m456m789m34p99s', '666z123m678p789s5p', '234s456s678s46p88s'].map(T), draws: T('5p'), rinshan: [], dora: [33] };
    const walls = () => {
      let n = 0;
      return () => (n++ === 0 ? Wall.fromScript(script) : Wall.build(`f${n}`));
    };
    const eng = GameEngine.newGame('tri', {}, walls());
    const five = eng.getState().hand.hands[0]!.find((t) => t.kind === parseHand('5p').tiles[0])!;
    const actions: Action[] = [{ type: 'discard', seat: 0, tileId: five.id }, { type: 'ron', seat: 1 }, { type: 'ron', seat: 2 }, { type: 'ron', seat: 3 }];
    for (const a of actions) eng.apply(a);
    expect(eng.getState().lastResult?.type).toBe('abort');
    const log = toMjaiLog('tri', {}, actions, undefined, walls()) as any[];
    expect(log.find((e) => e.type === 'ryukyoku')?.reason).toBe('sanchaho');
    expect(replayThroughEngine(log, { aka: 1, length: 'hanchan' }).filter((h) => !h.ok)).toEqual([]);
    // libriichi-style logs (as real Tenhou archives are converted) give no reason
    const bare = log.map((e) => (e.type === 'ryukyoku' ? { ...e, reason: undefined } : e));
    expect(replayThroughEngine(bare, { aka: 1, length: 'hanchan' }).filter((h) => !h.ok)).toEqual([]);
    // and the engine's own replay takes the same walls
    expect(GameEngine.replay('tri', {}, actions, { wallFor: walls() }).getState().lastResult?.type).toBe('abort');
  });
});

describe('mjai: a double ron where one win has a pao payer', () => {
  it("each hora carries its own payments, and they add up to the hand's", async () => {
    const { Wall, parseHand } = await import('@mahjong/engine');
    const T = (s: string) => parseHand(s).tiles.map((kind) => ({ kind, red: false }));
    const k = (s: string) => parseHand(s).tiles[0]!;
    // seat 1 pons all three dragons (seat 2 feeds the third: pao) and waits on
    // 9p alone; seat 3 waits 6p/9p (ittsu, pinfu); seat 0 deals in the 9p
    const script = {
      hands: ['5z1m2m3m4m5m6m7m8m9m1p2p3p', '55z66z77z123m9p1s2s3s', '6z7z2468m2468p246s', '123m456m789m78p99s'].map(T),
      draws: T('9s1z1z1z1z9p'),
      rinshan: [],
      dora: [33],
    };
    const walls = () => {
      let n = 0;
      return () => (n++ === 0 ? Wall.fromScript(script) : Wall.build(`f${n}`));
    };
    const eng = GameEngine.newGame('pao2', {}, walls());
    const actions: Action[] = [];
    const act = (a: Action) => { eng.apply(a); actions.push(a); };
    const passAll = () => { for (const s of eng.pendingClaimants()) act({ type: 'pass', seat: s }); };
    const disc = (seat: number, t: string) => act({ type: 'discard', seat, tileId: eng.getState().hand.hands[seat]!.find((x) => x.kind === k(t))!.id });
    const drawn = () => act({ type: 'discard', seat: eng.getState().hand.turn, tileId: eng.getState().hand.drawn!.id });
    disc(0, '5z');
    act({ type: 'pon', seat: 1 }); passAll();
    disc(1, '1s'); passAll();
    disc(2, '6z');
    act({ type: 'pon', seat: 1 }); passAll();
    disc(1, '2s'); passAll();
    disc(2, '7z');
    act({ type: 'pon', seat: 1 }); passAll();
    disc(1, '3s'); passAll();
    drawn(); passAll(); // seat 2
    drawn(); passAll(); // seat 3
    disc(0, '9p');
    act({ type: 'ron', seat: 1 });
    act({ type: 'ron', seat: 3 });
    const r = eng.getState().lastResult!;
    expect(r.deltas).toEqual([-19900, 32000, -16000, 3900]);
    const log = toMjaiLog('pao2', {}, actions, undefined, walls()) as any[];
    const horas = log.filter((e) => e.type === 'hora');
    expect(horas.map((h) => h.deltas)).toEqual([[-16000, 32000, -16000, 0], [-3900, 0, 0, 3900]]);
    expect(replayThroughEngine(log, { aka: 1, length: 'hanchan' }).filter((h) => !h.ok)).toEqual([]);
  });
});
