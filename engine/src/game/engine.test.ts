import { describe, it, expect } from 'vitest';
import { GameEngine, parseHand, DEFAULT_RULES } from '../index.js';
import type { Action, CalledMeld, WallTile } from '../index.js';

/** Drive a full match to completion: tsumogiri discards, take any win greedily. */
function autoPlay(seed: string, rules = {}): GameEngine {
  const eng = GameEngine.newGame(seed, rules);
  let guard = 0;
  while (eng.getState().phase !== 'game_end') {
    if (++guard > 50000) throw new Error('loop guard tripped');
    if (eng.getState().phase === 'hand_end') {
      eng.advanceHand();
      continue;
    }
    const h = eng.getState().hand;
    if (h.sub === 'action') {
      const seat = h.turn;
      const legal = eng.legalActions(seat);
      const tsumo = legal.find((a) => a.type === 'tsumo');
      if (tsumo) {
        eng.apply(tsumo);
        continue;
      }
      // tsumogiri: discard the drawn tile (never riichi, never call-kan)
      const disc = legal.find(
        (a): a is Extract<Action, { type: 'discard' }> =>
          a.type === 'discard' && a.tileId === h.drawn?.id,
      ) ?? legal.find((a): a is Extract<Action, { type: 'discard' }> => a.type === 'discard');
      if (!disc) throw new Error('no discard available');
      eng.apply({ type: 'discard', seat: disc.seat, tileId: disc.tileId });
    } else {
      // claim phase: take ron if offered, otherwise pass
      const claims = h.claims!;
      for (const [seat, kinds] of claims.eligible) {
        if (claims.responses.has(seat)) continue;
        if (kinds.includes('ron')) eng.apply({ type: 'ron', seat });
        else eng.apply({ type: 'pass', seat });
        if (eng.getState().phase !== 'playing') break;
        if (eng.getState().hand.sub !== 'claim') break;
      }
    }
  }
  return eng;
}

/** Aggressive driver: take wins/kyuushu/kans/riichi and every call, to exercise
 *  calls, rinshan, chankan, riichi and the abortive-draw paths. */
function autoPlayAggressive(seed: string): GameEngine {
  const eng = GameEngine.newGame(seed);
  let guard = 0;
  while (eng.getState().phase !== 'game_end') {
    if (++guard > 100000) throw new Error('loop guard');
    if (eng.getState().phase === 'hand_end') {
      eng.advanceHand();
      continue;
    }
    const h = eng.getState().hand;
    if (h.sub === 'action') {
      const legal = eng.legalActions(h.turn);
      const pick =
        legal.find((a) => a.type === 'tsumo') ??
        legal.find((a) => a.type === 'kyuushu') ??
        legal.find((a) => a.type === 'ankan') ??
        legal.find((a) => a.type === 'kakan') ??
        legal.find((a) => a.type === 'discard' && a.riichi) ??
        legal.find((a) => a.type === 'discard');
      eng.apply(pick!);
    } else {
      for (const seat of h.claims!.eligible.keys()) {
        if (h.claims!.responses.has(seat)) continue;
        const legal = eng.legalActions(seat);
        const pick =
          legal.find((a) => a.type === 'ron') ??
          legal.find((a) => a.type === 'daiminkan') ??
          legal.find((a) => a.type === 'pon') ??
          legal.find((a) => a.type === 'chi') ??
          legal.find((a) => a.type === 'pass')!;
        eng.apply(pick);
        if (eng.getState().phase !== 'playing' || eng.getState().hand.sub !== 'claim') break;
      }
    }
  }
  return eng;
}

const total = (scores: number[], sticks: number) =>
  scores.reduce((a, b) => a + b, 0) + sticks * 1000;

describe('game engine — full match flow', () => {
  it('sets up the opening hand correctly', () => {
    const eng = GameEngine.newGame('seed-open');
    const s = eng.getState();
    expect(s.phase).toBe('playing');
    expect(s.dealer).toBe(0);
    expect(s.hand.turn).toBe(0);
    // dealer has drawn: 14 tiles, others 13
    expect(s.hand.hands[0]!.length).toBe(14);
    expect(s.hand.hands[1]!.length).toBe(13);
    expect(eng.wallRemaining()).toBe(70 - 1); // dealer's first draw taken
    const legal = eng.legalActions(0);
    expect(legal.some((a) => a.type === 'discard')).toBe(true);
    expect(eng.legalActions(1)).toEqual([]); // not their turn
  });

  it('plays many full matches to game_end without breaking invariants', () => {
    for (let i = 0; i < 12; i++) {
      const eng = autoPlay(`match-${i}`);
      const s = eng.getState();
      expect(s.phase).toBe('game_end');
      expect(s.standings).toBeDefined();
      // points are conserved: scores + outstanding sticks always total 100000
      expect(total(s.scores, s.riichiSticks)).toBe(100000);
      expect(s.riichiSticks).toBe(0); // consumed/awarded by game end
      const st = s.standings!;
      expect(st.map((x) => x.placement)).toEqual([1, 2, 3, 4]);
      // standings sorted by score descending
      for (let p = 1; p < 4; p++) expect(st[p - 1]!.score).toBeGreaterThanOrEqual(st[p]!.score);
      // every seat represented exactly once
      expect(new Set(st.map((x) => x.seat)).size).toBe(4);
      // final points (uma + oka) are zero-sum
      expect(Math.round(st.reduce((a, x) => a + x.finalPoints, 0))).toBe(0);
    }
  });

  it('respects conservation mid-game at every hand boundary', () => {
    const eng = GameEngine.newGame('mid-check');
    let guard = 0;
    while (eng.getState().phase !== 'game_end') {
      if (++guard > 50000) throw new Error('guard');
      const s = eng.getState();
      expect(total(s.scores, s.riichiSticks)).toBe(100000);
      if (s.phase === 'hand_end') {
        eng.advanceHand();
        continue;
      }
      const h = s.hand;
      if (h.sub === 'action') {
        const legal = eng.legalActions(h.turn);
        const tsumo = legal.find((a) => a.type === 'tsumo');
        if (tsumo) eng.apply(tsumo);
        else {
          const d = legal.find((a) => a.type === 'discard')!;
          eng.apply(d);
        }
      } else {
        for (const [seat, kinds] of h.claims!.eligible) {
          if (h.claims!.responses.has(seat)) continue;
          eng.apply(kinds.includes('ron') ? { type: 'ron', seat } : { type: 'pass', seat });
          if (eng.getState().phase !== 'playing' || eng.getState().hand.sub !== 'claim') break;
        }
      }
    }
    expect(total(eng.getState().scores, 0)).toBe(100000);
  });

  it('survives aggressive play (calls, kans, riichi, kyuushu, aborts) with conservation', () => {
    for (let i = 0; i < 20; i++) {
      const eng = autoPlayAggressive(`aggro-${i}`);
      const s = eng.getState();
      expect(s.phase).toBe('game_end');
      expect(total(s.scores, s.riichiSticks)).toBe(100000);
      expect(s.standings!.map((x) => x.placement)).toEqual([1, 2, 3, 4]);
    }
  });

  it('supports tonpuusen (East-only) length', () => {
    const eng = autoPlay('tonpuu-1', { length: 'tonpuusen' });
    expect(eng.getState().phase).toBe('game_end');
    expect(total(eng.getState().scores, 0)).toBe(100000);
  });
});

describe('game engine — view redaction', () => {
  it('only the drawer sees its drawnId (ids encode the kind)', () => {
    const eng = GameEngine.newGame('seed-redact');
    // dealer (seat 0) has just drawn
    expect(eng.publicView(0).seats[0]!.drawnId).toBeDefined();
    for (const seat of [1, 2, 3]) expect(eng.publicView(seat).seats[seat]!.drawnId).toBeUndefined();
    // after the dealer discards (and claims resolve), seat 1 draws: seat 0 must not see it
    const disc = eng.legalActions(0).find((a) => a.type === 'discard')!;
    eng.apply(disc);
    while (eng.getState().hand.sub === 'claim') {
      for (const seat of [1, 2, 3]) if (eng.legalActions(seat).length) eng.apply({ type: 'pass', seat });
    }
    expect(eng.getState().hand.turn).toBe(1);
    expect(eng.publicView(1).seats[1]!.drawnId).toBeDefined();
    for (const seat of [0, 2, 3]) expect(eng.publicView(seat).seats[seat]!.drawnId).toBeUndefined();
  });
});

describe('game engine — blockedWin (why a win is not offered)', () => {
  let nextId = 2000;
  const wt = (kind: number, red = false): WallTile => ({ kind, red, id: nextId++ });
  const handTiles = (spec: string): WallTile[] => parseHand(spec).tiles.map((k) => wt(k));
  /** honor-only filler that can never chi/pon a suited tile (ranks cycle, max 4 each) */
  const honorFiller = (n: number): WallTile[] => {
    const out: WallTile[] = [];
    let k = 27;
    while (out.length < n) {
      out.push(wt(k));
      k = k < 33 ? k + 1 : 27;
    }
    return out;
  };

  /**
   * Seat 3 discards `winKind`; seat 1 is the victim whose hand we control.
   * Seat 2 is given a pair of `winKind` so a claim window reliably opens even
   * when seat 1 itself cannot claim anything (no pon shape, not shimocha).
   */
  const discardTo = (opts: {
    concealed: string;
    melds?: CalledMeld[];
    ownDiscards?: number[];
    winKind: number;
    openerPon?: boolean;
  }): GameEngine => {
    const eng = GameEngine.newGame('blocked-win');
    const h = eng.getState().hand;
    h.hands[1] = handTiles(opts.concealed);
    h.melds[1] = opts.melds ?? [];
    h.discards[1] = (opts.ownDiscards ?? []).map((kind) => ({
      kind,
      red: false,
      tsumogiri: false,
      riichi: false,
    }));
    // seats 0 and 2: harmless honor hands (seat 2 optionally holds a pon pair)
    h.hands[0] = honorFiller(13);
    h.hands[2] = opts.openerPon
      ? [wt(opts.winKind), wt(opts.winKind), ...honorFiller(11)]
      : honorFiller(13);
    // seat 3 is on turn and discards the winning tile
    const win = wt(opts.winKind);
    h.hands[3] = [win, ...honorFiller(13)];
    h.drawn = win;
    h.turn = 3;
    h.sub = 'action';
    eng.apply({ type: 'discard', seat: 3, tileId: win.id });
    return eng;
  };

  const chi123m: CalledMeld = { type: 'chi', tiles: [0, 1, 2], low: 0, aka: 0, from: 3, takenKind: 0 };

  it('(a) tenpai no-yaku hand facing its winning discard reports no-yaku and offers no ron', () => {
    // open hand (chi 123m) completing on 6p via 45p ryanmen: no yaku at all.
    const eng = discardTo({
      concealed: '456p 789p 99s 45p',
      melds: [chi123m],
      winKind: parseHand('6p').tiles[0]!,
      openerPon: true,
    });
    const view = eng.publicView(1);
    // it can't call, so it sees no claim window — only why its own win isn't on
    expect(view.sub).toBe('wait');
    expect(view.blockedWin).toBeDefined();
    expect(view.blockedWin!.reason).toBe('no-yaku');
    expect(view.blockedWin!.tsumo).toBe(false);
    expect(view.blockedWin!.tile.kind).toBe(parseHand('6p').tiles[0]!);
    // no ron is offered anywhere
    expect(view.legal.some((a) => a.type === 'ron')).toBe(false);
    expect(view.claim).toBeUndefined();
  });

  it('(b) furiten tenpai hand reports furiten and offers no ron', () => {
    // closed tanyao waiting 4m/7m, but 4m is already in its own discards -> furiten.
    const eng = discardTo({
      concealed: '234m 56m 234p 567p 55s',
      ownDiscards: [parseHand('4m').tiles[0]!],
      winKind: parseHand('7m').tiles[0]!,
      openerPon: true,
    });
    const view = eng.publicView(1);
    // it can't call, so it sees no claim window — only why its own win isn't on
    expect(view.sub).toBe('wait');
    expect(view.blockedWin).toBeDefined();
    expect(view.blockedWin!.reason).toBe('furiten');
    expect(view.blockedWin!.tsumo).toBe(false);
    expect(view.legal.some((a) => a.type === 'ron')).toBe(false);
    expect(view.claim).toBeUndefined();
  });

  it('(c) a normal winnable hand still offers ron and has no blockedWin', () => {
    // same closed tanyao shape as (b) but NOT furiten (no 4m/7m discarded).
    const eng = discardTo({
      concealed: '234m 56m 234p 567p 55s',
      winKind: parseHand('7m').tiles[0]!,
    });
    const view = eng.publicView(1);
    expect(view.sub).toBe('claim');
    expect(view.blockedWin).toBeUndefined();
    expect(view.claim).toBeDefined();
    expect(view.claim!.kinds).toContain('ron');
    expect(view.legal.some((a) => a.type === 'ron')).toBe(true);
  });

  it('(d) a tenpai no-yaku hand that DRAWS its winning tile reports no-yaku (tsumo side)', () => {
    // open hand, so menzen tsumo is unavailable and there is no other yaku.
    const eng = GameEngine.newGame('blocked-tsumo');
    const h = eng.getState().hand;
    const draw = wt(parseHand('6p').tiles[0]!);
    h.hands[1] = [...handTiles('456p 789p 99s 45p'), draw];
    h.melds[1] = [chi123m];
    h.drawn = draw;
    h.turn = 1;
    h.sub = 'action';
    const view = eng.publicView(1);
    expect(view.blockedWin).toBeDefined();
    expect(view.blockedWin!.reason).toBe('no-yaku');
    expect(view.blockedWin!.tsumo).toBe(true);
    expect(view.legal.some((a) => a.type === 'tsumo')).toBe(false);
  });
});

describe('kuikae', () => {
  it('bans swap-call kinds right after a call, but never every tile', () => {
    const eng = GameEngine.newGame('kuikae', DEFAULT_RULES);
    const h = eng.getState().hand;
    const seat = h.turn;
    h.drawn = null; // as right after a call
    const banned = h.hands[seat]![0]!.kind;
    h.kuikae = [banned];
    const legal = eng.legalActions(seat).filter((a) => a.type === 'discard') as any[];
    expect(legal.some((a) => h.hands[seat]!.find((t) => t.id === a.tileId)!.kind === banned)).toBe(false);
    const bad = h.hands[seat]!.find((t) => t.kind === banned)!;
    expect(() => eng.apply({ type: 'discard', seat, tileId: bad.id })).toThrow(/not a legal move|kuikae/);
    h.kuikae = [...new Set(h.hands[seat]!.map((t) => t.kind))];
    expect(eng.legalActions(seat).some((a) => a.type === 'discard')).toBe(true);
  });
});
