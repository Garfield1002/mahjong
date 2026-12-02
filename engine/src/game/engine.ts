/**
 * Authoritative riichi game state machine.
 *
 * Pure-ish: a GameEngine owns one GameState and advances it by applying
 * validated player Actions, emitting GameEvents. Everything is derived from
 * (seed, action-log), so the server can persist just that and replay.
 *
 * Covers the full single/multi-hand flow: draw/discard, riichi, chi/pon/kan
 * (incl. rinshan + chankan), tsumo/ron (incl. double ron + triple-ron abort),
 * exhaustive draw with noten payments, dealer rotation, honba, riichi sticks,
 * round progression, tobi, and all-last end with uma/oka standings.
 * Abortive draws: kyuushu kyuuhai, triple ron, four riichi, four kans
 * (different players), and four identical opening winds.
 */

import { Wall, type WallTile } from '../wall.js';
import { countsOf, isSuited, isWind, isYaochuu, rankOf, YAOCHUU_KINDS } from '../tiles.js';
import { isAgari, isTenpai, shanten, shantenKokushi } from '../shanten.js';
import { scoreHand } from '../score.js';
import type { CalledMeld, ScoreInput, ScoreResult } from '../types.js';
import {
  type RuleConfig,
  type GameState,
  type HandState,
  type Action,
  type GameEvent,
  type ClaimKind,
  type ClaimResponse,
  type HandResult,
  type WinInfo,
  type Standing,
  type Discard,
  type BlockedWin,
  DEFAULT_RULES,
} from './types.js';

const SEATS = [0, 1, 2, 3];

function sortHand(h: WallTile[]): void {
  h.sort((a, b) => a.kind - b.kind || Number(a.red) - Number(b.red));
}

/** kuikae: after a pon, its kind; after a chi, the called kind and the tile at the run's other end */
function kuikaeKinds(type: 'pon' | 'chi', called: number, run: number[]): number[] {
  if (type === 'pon') return [called];
  const lo = run[0]!;
  const hi = run[2]!;
  const out = [called];
  if (called === lo && hi % 9 !== 8) out.push(hi + 1);
  if (called === hi && lo % 9 !== 0) out.push(lo - 1);
  return out;
}

export class GameEngine {
  /** true while rebuilding from a saved action log */
  private replaying = false;
  state: GameState;
  /** seat that declared riichi on the currently-open discard (stick pending) */
  private pendingRiichi: number | null = null;

  private constructor(state: GameState) {
    this.state = state;
  }

  /**
   * Where each hand's wall comes from. By default it's built from the seed;
   * a replay of a recorded game supplies the recorded walls instead.
   */
  private wallFor: ((s: GameState) => Wall) | null = null;

  /** a game whose hands use the given walls (e.g. replaying a recorded game) */
  static withWalls(rules: Partial<RuleConfig>, wallFor: (s: GameState) => Wall): GameEngine {
    return GameEngine.newGame('scripted', rules, wallFor);
  }

  static newGame(seed: string, rules: Partial<RuleConfig> = {}, wallFor?: (s: GameState) => Wall): GameEngine {
    const r: RuleConfig = { ...DEFAULT_RULES, ...rules };
    const eng = new GameEngine({
      seed,
      rules: r,
      scores: SEATS.map(() => r.startPoints),
      roundWind: 27,
      kyoku: 1,
      honba: 0,
      riichiSticks: 0,
      dealer: 0,
      phase: 'playing',
      hand: null as unknown as HandState,
    });
    if (wallFor) eng.wallFor = wallFor;
    eng.startHand();
    return eng;
  }

  /**
   * Reconstruct a game by replaying a recorded action log (event-sourcing).
   * Every action is checked against legalActions(), as in live play, so an
   * illegal log throws. `lenient` skips that check — only for logs this engine
   * already validated when they were played (e.g. a server's own snapshots
   * saved by an older version whose rules have since been tightened).
   * `wallFor` replays a game played on scripted walls (see withWalls).
   */
  static replay(
    seed: string,
    rules: Partial<RuleConfig>,
    actions: Action[],
    opts: { lenient?: boolean; wallFor?: (s: GameState) => Wall } = {},
  ): GameEngine {
    const eng = GameEngine.newGame(seed, rules, opts.wallFor);
    eng.replaying = !!opts.lenient;
    try {
      actions.forEach((a, i) => {
        try {
          eng.apply(a);
        } catch (err) {
          throw new Error(`replay: action ${i} (${a.type}${'seat' in a ? ` by seat ${a.seat}` : ''}): ${(err as Error).message}`);
        }
      });
    } finally {
      eng.replaying = false;
    }
    return eng;
  }

  // ---- hand setup ----

  private startHand(): GameEvent[] {
    const s = this.state;
    const wall = this.wallFor ? this.wallFor(s) : Wall.build(`${s.seed}:${s.roundWind}:${s.kyoku}:${s.honba}`, {
      akaPerSuit: s.rules.aka,
    });
    const { hands } = wall.deal();
    hands.forEach(sortHand);
    this.wall = wall;
    s.hand = {
      hands,
      melds: [[], [], [], []],
      discards: [[], [], [], []],
      turn: s.dealer,
      sub: 'action',
      drawn: null,
      lastDiscard: null,
      claims: null,
      riichi: [false, false, false, false],
      ippatsu: [false, false, false, false],
      doubleRiichi: [false, false, false, false],
      firstGoAround: true,
      discardCount: [0, 0, 0, 0],
      rinshan: false,
      pendingKanDora: false,
      furitenLock: [false, false, false, false],
      furitenBy: [null, null, null, null],
      pendingAbort: null,
    };
    s.phase = 'playing';
    this.pendingRiichi = null;
    this.pendingKakan = null;
    this.pendingAnkan = null;
    const events: GameEvent[] = [
      {
        type: 'hand_start',
        dealer: s.dealer,
        roundWind: s.roundWind,
        kyoku: s.kyoku,
        honba: s.honba,
        dora: wall.doraIndicators()[0]!,
      },
    ];
    events.push(...this.drawFor(s.dealer));
    return events;
  }

  private wall!: Wall;

  private canKan(): boolean {
    return this.wall.liveRemaining() > 0 && this.wall.canRinshan();
  }

  private drawFor(seat: number): GameEvent[] {
    const h = this.state.hand;
    if (this.wall.liveRemaining() <= 0) {
      return this.exhaustiveDraw();
    }
    const t = this.wall.draw();
    h.hands[seat]!.push(t);
    sortHand(h.hands[seat]!);
    h.drawn = t;
    h.turn = seat;
    h.sub = 'action';
    h.rinshan = false;
    // ippatsu window for other seats is unaffected by a plain draw
    if (!h.riichi[seat]) (h.furitenLock[seat] = false), (h.furitenBy[seat] = null); // temporary furiten clears on own draw
    return [{ type: 'draw', seat, tile: t }];
  }

  /** Can `seat` declare riichi by discarding `tileId`? (menzen, tenpai after, funded, tiles left) */
  /** in riichi: would an ankan of `kind` (just drawn) leave the waits unchanged? */
  private riichiKanKeepsWaits(seat: number, kind: number): boolean {
    const h = this.state.hand;
    const melds = h.melds[seat]!.length;
    const before = countsOf(h.hands[seat]!.map((t) => t.kind));
    before[kind]!--; // the hand as it stood when riichi was declared
    const after = before.slice();
    after[kind] = 0; // the four go into the kan
    const waits = (c: number[], m: number) => {
      const out: number[] = [];
      for (let k = 0; k < 34; k++) {
        if (c[k]! >= 4) continue;
        c[k]!++;
        if (isAgari(c, m)) out.push(k);
        c[k]!--;
      }
      return out.join(',');
    };
    const w = waits(before, melds);
    return w !== '' && w === waits(after, melds + 1);
  }

  /** can `seat` choose between a red and a plain five when giving up `n` tiles of `kind`? */
  private redChoice(seat: number, kind: number, n: number): boolean {
    if (kind >= 27 || kind % 9 !== 4) return false;
    const same = this.state.hand.hands[seat]!.filter((t) => t.kind === kind);
    const reds = same.filter((t) => t.red).length;
    const plain = same.length - reds;
    return Math.min(n, reds) > Math.max(0, n - plain); // most reds usable > fewest reds forced
  }

  /** the kinds `seat` could discard with a riichi declaration (same test as canDeclareRiichi, once per kind) */
  private riichiDiscardKinds(seat: number): Set<number> {
    const s = this.state;
    const h = s.hand;
    const out = new Set<number>();
    if (h.riichi[seat] || s.scores[seat]! < 1000 || this.wall.liveRemaining() < 4) return out;
    if (!h.melds[seat]!.every((m) => m.type === 'ankan')) return out;
    const melds = h.melds[seat]!.length;
    const counts = countsOf(h.hands[seat]!.map((t) => t.kind));
    // a 14-tile hand's shanten is the best over its discards: above 0, no discard reaches tenpai
    if (shanten(counts, melds) > 0) return out;
    for (let k = 0; k < 34; k++) {
      if (!counts[k]) continue;
      counts[k]!--;
      if (isTenpai(counts, melds)) out.add(k);
      counts[k]!++;
    }
    return out;
  }

  private canDeclareRiichi(seat: number, tileId: number): boolean {
    const s = this.state;
    const h = s.hand;
    if (h.riichi[seat]) return false;
    if (!h.melds[seat]!.every((m) => m.type === 'ankan')) return false; // must be concealed
    if (s.scores[seat]! < 1000) return false;
    if (this.wall.liveRemaining() < 4) return false;
    const counts = countsOf(h.hands[seat]!.map((t) => t.kind));
    const tile = h.hands[seat]!.find((t) => t.id === tileId);
    if (!tile) return false;
    counts[tile.kind]!--;
    return isTenpai(counts, h.melds[seat]!.length); // karaten can't riichi
  }

  // ---- public API ----

  /** The live game state (not a copy): read it, never mutate it — change the game only through apply(). */
  getState(): GameState {
    return this.state;
  }

  /** Redacted snapshot for one seat: full own hand, opponents as counts only. */
  publicView(seat: number, names: string[] = ['P1', 'P2', 'P3', 'P4']): import('./types.js').PlayerView {
    const s = this.state;
    const h = s.hand;
    const seats = SEATS.map((i) => {
      const base = {
        seat: i,
        name: names[i] ?? `P${i + 1}`,
        score: s.scores[i]!,
        handCount: h.hands[i]!.length,
        // copies: a view is the caller's to keep or change, never a handle on the game
        melds: h.melds[i]!.map((m) => ({ ...m, tiles: [...m.tiles] })),
        discards: h.discards[i]!.map((d) => ({ ...d })),
        riichi: h.riichi[i]!,
      };
      if (i === seat) {
        return {
          ...base,
          hand: h.hands[i]!.map((t) => ({ kind: t.kind, red: t.red, id: t.id })),
          // only the drawer learns its draw: tile ids encode the kind (id>>2), so
          // sending another seat's drawnId would leak what they just drew
          ...(h.drawn && h.hands[i]!.some((t) => t.id === h.drawn!.id) ? { drawnId: h.drawn.id } : {}),
        };
      }
      return base;
    });
    const claimView =
      h.sub === 'claim' && h.claims?.eligible.has(seat)
        ? {
            tile: { kind: h.claims.tile.kind, red: h.claims.tile.red, id: h.claims.tile.id },
            from: h.claims.from,
            kinds: h.claims.eligible.get(seat)!,
          }
        : undefined;
    return {
      you: seat,
      phase: s.phase,
      roundWind: s.roundWind,
      kyoku: s.kyoku,
      honba: s.honba,
      riichiSticks: s.riichiSticks,
      dealer: s.dealer,
      turn: h.turn,
      // a claim window shows only to seats that may call: others just wait (as
      // they do after any discard), so no one learns that someone else can call
      sub: h.sub === 'claim' && !h.claims?.eligible.has(seat) ? 'wait' : h.sub,
      seats,
      doraIndicators: this.wall.doraIndicators(),
      wallRemaining: this.wall.liveRemaining(),
      legal: this.legalActions(seat),
      ...(claimView ? { claim: claimView } : {}),
      ...(() => {
        const bw = this.blockedWinFor(seat);
        return bw ? { blockedWin: bw } : {};
      })(),
      ...(h.furitenLock[seat] ? { furitenLock: true } : {}),
      ...(h.furitenLock[seat] && h.furitenBy[seat] ? { furitenBy: { ...h.furitenBy[seat]! } } : {}),
      ...(s.lastResult ? { lastResult: structuredClone(s.lastResult) } : {}),
      ...(s.standings ? { standings: structuredClone(s.standings) } : {}),
    };
  }

  /** turn over a kan-dora still held back from an earlier open/added kan */
  private revealHeldKanDora(): GameEvent[] {
    const h = this.state.hand;
    if (!h.pendingKanDora) return [];
    h.pendingKanDora = false;
    return this.wall.revealKanDora().map((indicator) => ({ type: 'dora' as const, indicator }));
  }

  /** the dora indicators showing now (for logs and replays) */
  doraIndicatorsForLog(): number[] {
    return this.wall.doraIndicators();
  }

  wallRemaining(): number {
    return this.wall.liveRemaining();
  }

  /** Legal actions for a seat in the current phase. */
  legalActions(seat: number): Action[] {
    const s = this.state;
    if (s.phase !== 'playing') return [];
    const h = s.hand;
    const out: Action[] = [];

    if (h.sub === 'action' && h.turn === seat) {
      const hand = h.hands[seat]!;
      const counts = countsOf(hand.map((t) => t.kind));
      // tsumo
      if (h.drawn && this.canWin(seat, h.drawn.kind, true)) out.push({ type: 'tsumo', seat });
      // kyuushu kyuuhai: first uninterrupted turn with 9+ distinct terminals/honors
      if (this.canKyuushu(seat)) out.push({ type: 'kyuushu', seat });
      // discards (if riichi, only the drawn tile unless just declared)
      if (h.riichi[seat]) {
        if (h.drawn) out.push({ type: 'discard', seat, tileId: h.drawn.id });
      } else {
        const seen = new Set<number>();
        const banned = this.kuikaeBan(seat);
        const riichiOn = this.riichiDiscardKinds(seat);
        for (const t of hand) {
          if (seen.has(t.id) || banned.has(t.kind)) continue;
          seen.add(t.id);
          const canRiichi = riichiOn.has(t.kind);
          out.push({ type: 'discard', seat, tileId: t.id, ...(canRiichi ? { riichi: true } : {}) });
        }
      }
      // kans: only with a drawn tile in hand (right after a pon/chi the caller
      // must discard first), and in riichi only an ankan of the tile just drawn
      // that leaves the waits exactly as they were (Tenhou)
      if (this.canKan() && h.drawn) {
        if (!h.riichi[seat]) {
          for (let k = 0; k < 34; k++) {
            if (counts[k]! === 4) out.push({ type: 'ankan', seat, kind: k });
          }
          for (const m of h.melds[seat]!) {
            if (m.type === 'pon' && counts[m.low]! >= 1) out.push({ type: 'kakan', seat, kind: m.low });
          }
        } else if (counts[h.drawn.kind]! === 4 && this.riichiKanKeepsWaits(seat, h.drawn.kind)) {
          out.push({ type: 'ankan', seat, kind: h.drawn.kind });
        }
      }
    } else if (h.sub === 'claim' && h.claims?.eligible.has(seat) && !h.claims.responses.has(seat)) {
      const kinds = h.claims.eligible.get(seat)!;
      for (const k of kinds) {
        if (k === 'chi') {
          for (const pair of this.chiOptions(seat, h.claims.tile.kind)) {
            out.push({ type: 'chi', seat, tiles: pair });
            if (pair.some((p) => this.redChoice(seat, p, 1))) out.push({ type: 'chi', seat, tiles: pair, red: true });
          }
        } else if (k === 'ron') out.push({ type: 'ron', seat });
        else if (k === 'pon') {
          out.push({ type: 'pon', seat });
          if (this.redChoice(seat, h.claims.tile.kind, 2)) out.push({ type: 'pon', seat, red: true });
        }
        else if (k === 'daiminkan') out.push({ type: 'daiminkan', seat });
      }
      out.push({ type: 'pass', seat });
    }
    return out;
  }

  /** is this exact action among the seat's legal actions right now? */
  isOffered(action: Action): boolean {
    if (action.type === 'advance') return this.state.phase === 'hand_end';
    for (const a of this.legalActions(action.seat)) {
      if (a.type !== action.type) continue;
      switch (a.type) {
        case 'discard': {
          const r = action as Extract<Action, { type: 'discard' }>;
          if (a.tileId === r.tileId && (!r.riichi || a.riichi)) return true;
          break;
        }
        case 'ankan':
        case 'kakan':
          if (a.kind === (action as typeof a).kind) return true;
          break;
        case 'chi': {
          const t = (action as typeof a).tiles;
          if (a.tiles[0] === t[0] && a.tiles[1] === t[1] && !!a.red === !!(action as typeof a).red) return true;
          break;
        }
        case 'pon':
          if (!!a.red === !!(action as typeof a).red) return true;
          break;
        default:
          return true;
      }
    }
    return false;
  }

  /** Eligible claimants who have not yet responded (for a claim-window timer). */
  pendingClaimants(): number[] {
    const h = this.state.hand;
    if (h.sub !== 'claim' || !h.claims) return [];
    return [...h.claims.eligible.keys()].filter((seat) => !h.claims!.responses.has(seat));
  }

  apply(action: Action): GameEvent[] {
    if (action.type === 'advance') {
      if (this.state.phase !== 'hand_end' && !this.replaying) throw new Error('advance: no hand has ended');
      return this.advanceHand();
    }
    const s = this.state;
    if (s.phase !== 'playing') throw new Error('game not in playing phase');
    // the engine applies only what legalActions offers (a discard may drop its
    // riichi flag). Lenient replays of a server's own saves skip this.
    if (!this.replaying && !this.isOffered(action)) throw new Error(`not a legal move: ${action.type}`);
    const h = s.hand;
    switch (action.type) {
      case 'discard':
        return this.doDiscard(action.seat, action.tileId, action.riichi ?? false);
      case 'tsumo':
        return this.doTsumo(action.seat);
      case 'kyuushu':
        return this.doKyuushu(action.seat);
      case 'ankan':
        return this.doAnkan(action.seat, action.kind);
      case 'kakan':
        return this.doKakan(action.seat, action.kind);
      case 'ron':
      case 'pon':
      case 'daiminkan':
      case 'chi':
      case 'pass':
        if (h.sub !== 'claim' || !h.claims) throw new Error('no open claim');
        return this.recordClaim(action);
    }
  }

  // ---- discard + claim opening ----

  private doDiscard(seat: number, tileId: number, declareRiichi: boolean): GameEvent[] {
    const h = this.state.hand;
    if (h.sub !== 'action' || h.turn !== seat) throw new Error('not your turn');
    const hand = h.hands[seat]!;
    const idx = hand.findIndex((t) => t.id === tileId);
    if (idx < 0) throw new Error('tile not in hand');
    const tile = hand[idx]!;
    const tsumogiri = h.drawn?.id === tileId;

    if (declareRiichi && !this.canDeclareRiichi(seat, tileId)) throw new Error('cannot riichi');
    if (!this.replaying && this.kuikaeBan(seat).has(tile.kind)) throw new Error("Can't discard that tile right after calling (kuikae)");
    h.kuikae = undefined;

    // discarding closes this seat's ippatsu window (unless this is the riichi-declaring discard,
    // whose ippatsu is only set on acceptance after claims resolve)
    if (h.ippatsu[seat]) h.ippatsu[seat] = false;
    // temporary furiten (from passing a ron) ends with your own discard;
    // riichi furiten never does
    if (!h.riichi[seat]) (h.furitenLock[seat] = false), (h.furitenBy[seat] = null);

    hand.splice(idx, 1);
    h.drawn = null;
    const disc: Discard = {
      kind: tile.kind,
      red: tile.red,
      tsumogiri,
      riichi: declareRiichi,
    };
    h.discards[seat]!.push(disc);
    h.discardCount[seat]!++;
    h.lastDiscard = { seat, tile };
    this.pendingRiichi = declareRiichi ? seat : null;

    // an open/added kan's dora turns over now, as the kan-caller discards: Tenhou
    // (and its logs) show it just before the discard, and a ron on it counts it
    const events: GameEvent[] = [];
    if (h.pendingKanDora) {
      h.pendingKanDora = false;
      for (const ind of this.wall.revealKanDora()) events.push({ type: 'dora', indicator: ind });
    }
    events.push({ type: 'discard', seat, tile, riichi: declareRiichi });

    // open claims
    const eligible = this.claimants(seat, tile.kind);
    this.lockMissedWins(seat, tile.kind, h.discards[seat]!.length - 1);
    if (eligible.size > 0) {
      h.sub = 'claim';
      h.claims = { eligible, responses: new Map(), tile, from: seat };
    } else {
      events.push(...this.afterDiscardResolved());
    }
    return events;
  }

  /** After a discard has no pending claims (or claims resolved to pass). */
  private afterDiscardResolved(): GameEvent[] {
    const h = this.state.hand;
    const events: GameEvent[] = [];
    if (this.pendingRiichi !== null) {
      events.push(...this.acceptRiichi(this.pendingRiichi));
      this.pendingRiichi = null;
      if (h.riichi.every(Boolean)) {
        events.push(...this.endHand(this.abortResult('four riichi')));
        return events;
      }
    }
    h.claims = null;
    const from = h.lastDiscard!.seat;
    h.lastDiscard = null;
    // suukaikan: 4th kan by different players aborts after this discard
    if (h.pendingAbort) {
      events.push(...this.endHand(this.abortResult(h.pendingAbort)));
      return events;
    }
    // suufon renda: four identical opening wind discards
    if (this.fourWindAbort()) {
      events.push(...this.endHand(this.abortResult('four winds')));
      return events;
    }
    events.push(...this.drawFor((from + 1) % 4));
    return events;
  }

  private acceptRiichi(seat: number): GameEvent[] {
    const s = this.state;
    const h = s.hand;
    h.riichi[seat] = true;
    h.ippatsu[seat] = true;
    s.scores[seat]! -= 1000;
    s.riichiSticks += 1;
    if (h.firstGoAround && h.discardCount[seat]! === 1) h.doubleRiichi[seat] = true;
    return [{ type: 'riichi', seat }];
  }

  // ---- claims ----

  private recordClaim(action: Exclude<Action, { type: 'advance' }>): GameEvent[] {
    const h = this.state.hand;
    const claims = h.claims!;
    const seat = action.seat;
    if (!claims.eligible.has(seat)) throw new Error('not eligible to claim');
    let resp: ClaimResponse;
    switch (action.type) {
      case 'ron':
        resp = { type: 'ron' };
        break;
      case 'pon':
        resp = action.red ? { type: 'pon', red: true } : { type: 'pon' };
        break;
      case 'daiminkan':
        resp = { type: 'daiminkan' };
        break;
      case 'chi':
        resp = action.red ? { type: 'chi', tiles: action.tiles, red: true } : { type: 'chi', tiles: action.tiles };
        break;
      default:
        resp = { type: 'pass' };
    }
    // passing a possible ron sets furiten
    if (resp.type === 'pass' && claims.eligible.get(seat)!.includes('ron')) {
      h.furitenLock[seat] = true;
      h.furitenBy[seat] ??= { seat: claims.from, index: h.discards[claims.from]!.length - 1 };
    }
    claims.responses.set(seat, resp);

    // resolve once every eligible seat has responded
    for (const e of claims.eligible.keys()) {
      if (!claims.responses.has(e)) return [];
    }
    return this.resolveClaims();
  }

  private resolveClaims(): GameEvent[] {
    const h = this.state.hand;
    const claims = h.claims!;
    const rons: number[] = [];
    for (const [seat, resp] of claims.responses) {
      if (resp.type === 'ron') rons.push(seat);
    }

    if (rons.length >= 3) {
      this.pendingKakan = null;
      this.pendingAnkan = null;
      return this.endHand(this.abortResult('triple ron'));
    }
    if (rons.length >= 1) {
      const res = this.ronResult(rons, claims.tile, claims.from);
      this.pendingKakan = null;
      this.pendingAnkan = null;
      return this.endHand(res);
    }

    // a kokushi window on a closed kan that nobody took: complete the kan
    if (this.pendingAnkan) {
      const { seat, kind } = this.pendingAnkan;
      return this.completeAnkan(seat, kind);
    }
    // a chankan window that nobody robbed: complete the kan
    if (this.pendingKakan) {
      const { seat, kind } = this.pendingKakan;
      this.pendingKakan = null;
      h.claims = null;
      const idx = h.hands[seat]!.findIndex((t) => t.kind === kind);
      return this.completeKakan(seat, kind, idx);
    }

    // calls: pon/kan beat chi
    let caller: { seat: number; type: 'pon' | 'daiminkan' | 'chi'; tiles?: [number, number]; red?: boolean } | null =
      null;
    for (const [seat, resp] of claims.responses) {
      if (resp.type === 'pon' || resp.type === 'daiminkan') {
        caller = { seat, type: resp.type, red: resp.type === 'pon' && !!resp.red };
        break;
      }
    }
    if (!caller) {
      for (const [seat, resp] of claims.responses) {
        if (resp.type === 'chi') {
          caller = { seat, type: 'chi', tiles: resp.tiles, red: !!resp.red };
          break;
        }
      }
    }
    if (caller) return this.doCall(caller, claims.tile, claims.from);

    // all passed
    return this.afterDiscardResolved();
  }

  private doCall(
    caller: { seat: number; type: 'pon' | 'daiminkan' | 'chi'; tiles?: [number, number]; red?: boolean },
    tile: WallTile,
    from: number,
  ): GameEvent[] {
    const h = this.state.hand;
    const seat = caller.seat;
    // riichi that was pending (declarer's stick) still applies — a call doesn't cancel riichi,
    // only a ron on the riichi tile does; here there is no ron, so accept it.
    const events: GameEvent[] = [];
    if (this.pendingRiichi !== null) {
      events.push(...this.acceptRiichi(this.pendingRiichi));
      this.pendingRiichi = null;
    }

    // mark the tile as called in the discarder's pond
    const pond = h.discards[from]!;
    if (pond.length) pond[pond.length - 1]!.calledBy = seat;

    h.firstGoAround = false;
    h.ippatsu = [false, false, false, false];

    const hand = h.hands[seat]!;
    // plain fives first (the red stays in hand) unless the caller chose to use the red
    const removeKind = (kind: number, n: number, preferRed = !!caller.red): WallTile[] => {
      const taken: WallTile[] = [];
      const order = [...hand].sort((a, b) => (preferRed ? Number(b.red) - Number(a.red) : Number(a.red) - Number(b.red)));
      for (const t of order) {
        if (taken.length >= n) break;
        if (t.kind === kind) taken.push(t);
      }
      for (const t of taken) hand.splice(hand.indexOf(t), 1);
      return taken;
    };

    let meld: CalledMeld;
    let kind: ClaimKind | 'ankan' | 'kakan';
    if (caller.type === 'pon') {
      const used = removeKind(tile.kind, 2);
      meld = {
        type: 'pon',
        tiles: [tile.kind, tile.kind, tile.kind],
        low: tile.kind,
        aka: used.filter((t) => t.red).length + (tile.red ? 1 : 0),
        from,
        takenKind: tile.kind,
      };
      kind = 'pon';
    } else if (caller.type === 'daiminkan') {
      const used = removeKind(tile.kind, 3);
      meld = {
        type: 'minkan',
        tiles: [tile.kind, tile.kind, tile.kind, tile.kind],
        low: tile.kind,
        aka: used.filter((t) => t.red).length + (tile.red ? 1 : 0),
        from,
        takenKind: tile.kind,
      };
      kind = 'daiminkan';
    } else {
      // chi
      const [a, b] = caller.tiles!;
      const ua = removeKind(a, 1);
      const ub = removeKind(b, 1);
      const kinds = [a, b, tile.kind].sort((x, y) => x - y);
      meld = {
        type: 'chi',
        tiles: kinds,
        low: Math.min(...kinds),
        aka: [...ua, ...ub].filter((t) => t.red).length + (tile.red ? 1 : 0),
        from,
        takenKind: tile.kind,
      };
      kind = 'chi';
    }
    h.melds[seat]!.push(meld);
    if (caller.type === 'daiminkan') this.checkSuukaikan();
    // pao: this call completed the 3rd dragon set / 4th wind set
    if (caller.type !== 'chi') {
      const sets = (pred: (k: number) => boolean) => h.melds[seat]!.filter((m) => m.type !== 'chi' && pred(m.low)).length;
      const dragon = (k: number) => k >= 31;
      const wind = (k: number) => k >= 27 && k <= 30;
      if ((dragon(tile.kind) && sets(dragon) === 3) || (wind(tile.kind) && sets(wind) === 4)) {
        h.pao ??= [null, null, null, null];
        h.pao[seat] = from;
      }
    }
    h.claims = null;
    h.lastDiscard = null;
    sortHand(hand);

    events.push({ type: 'call', seat, kind, from, tile });

    if (caller.type === 'daiminkan') {
      // rinshan draw; kan-dora revealed after the ensuing discard (minkan timing)
      events.push(...this.revealHeldKanDora()); // a kan right after a kan shows the earlier one
      const rt = this.wall.drawRinshan();
      this.wall.holdKanDora(); // this kan's dora waits for the discard
      hand.push(rt);
      sortHand(hand);
      h.drawn = rt;
      h.turn = seat;
      h.sub = 'action';
      h.rinshan = true;
      h.pendingKanDora = true;
      events.push({ type: 'draw', seat, tile: rt });
    } else {
      // pon / chi: caller must discard, no draw; no swap-calling
      h.kuikae = kuikaeKinds(caller.type, tile.kind, meld.tiles);
      h.drawn = null;
      h.turn = seat;
      h.sub = 'action';
      h.rinshan = false;
    }
    return events;
  }

  // ---- kans from own hand ----

  private doAnkan(seat: number, kind: number): GameEvent[] {
    const h = this.state.hand;
    if (h.sub !== 'action' || h.turn !== seat) throw new Error('not your turn');
    const hand = h.hands[seat]!;
    const ids = hand.filter((t) => t.kind === kind);
    if (ids.length < 4) throw new Error('no ankan available');
    // a closed kan can be robbed only by a complete kokushi (Tenhou)
    const robbers = SEATS.filter((o) => {
      if (o === seat) return false;
      const c = countsOf(h.hands[o]!.map((t) => t.kind));
      c[kind]!++;
      return shantenKokushi(c) === -1 && this.canWin(o, kind, false, true);
    });
    if (robbers.length > 0) {
      const eligible = new Map<number, ClaimKind[]>();
      for (const o of robbers) eligible.set(o, ['ron']);
      h.sub = 'claim';
      h.claims = { eligible, responses: new Map(), tile: ids[0]!, from: seat };
      this.pendingAnkan = { seat, kind };
      return [{ type: 'call', seat, kind: 'ankan', tile: ids[0]! }];
    }
    return this.completeAnkan(seat, kind);
  }

  private pendingAnkan: { seat: number; kind: number } | null = null;

  private completeAnkan(seat: number, kind: number): GameEvent[] {
    const h = this.state.hand;
    const hand = h.hands[seat]!;
    const used = hand.filter((t) => t.kind === kind).slice(0, 4);
    for (const t of used) hand.splice(hand.indexOf(t), 1);
    h.melds[seat]!.push({
      type: 'ankan',
      tiles: [kind, kind, kind, kind],
      low: kind,
      aka: used.filter((t) => t.red).length,
    });
    this.checkSuukaikan();
    h.firstGoAround = false;
    h.ippatsu = [false, false, false, false];
    const held = this.revealHeldKanDora(); // an earlier open kan's dora shows now too
    const rt = this.wall.drawRinshan();
    hand.push(rt);
    sortHand(hand);
    h.drawn = rt;
    h.rinshan = true;
    h.turn = seat;
    h.sub = 'action';
    h.claims = null;
    this.pendingAnkan = null;
    // ankan: kan-dora revealed immediately
    return [
      ...held,
      { type: 'call', seat, kind: 'ankan', tile: used[0]! },
      { type: 'dora', indicator: this.wall.doraIndicators().at(-1)! },
      { type: 'draw', seat, tile: rt },
    ];
  }

  private doKakan(seat: number, kind: number): GameEvent[] {
    const h = this.state.hand;
    if (h.sub !== 'action' || h.turn !== seat) throw new Error('not your turn');
    const hand = h.hands[seat]!;
    const pon = h.melds[seat]!.find((m) => m.type === 'pon' && m.low === kind);
    if (!pon) throw new Error('no matching pon to kakan');
    const idx = hand.findIndex((t) => t.kind === kind);
    if (idx < 0) throw new Error('no tile to kakan');

    // chankan: others may ron this tile
    const robbers = SEATS.filter((o) => o !== seat && this.canWin(o, kind, false, true));
    this.lockMissedWins(seat, kind, null);
    if (robbers.length > 0) {
      const added = hand[idx]!;
      // open a chankan ron window
      const eligible = new Map<number, ClaimKind[]>();
      for (const o of robbers) eligible.set(o, ['ron']);
      h.sub = 'claim';
      h.claims = { eligible, responses: new Map(), tile: added, from: seat };
      // tentatively remove nothing until resolved; store the kakan intent
      this.pendingKakan = { seat, kind, tileIdx: idx };
      return [{ type: 'call', seat, kind: 'kakan', tile: added }];
    }
    // announce the kan (observers, logs) before the replacement draw
    return [{ type: 'call', seat, kind: 'kakan', tile: hand[idx]! }, ...this.completeKakan(seat, kind, idx)];
  }

  private pendingKakan: { seat: number; kind: number; tileIdx: number } | null = null;

  private completeKakan(seat: number, kind: number, idx: number): GameEvent[] {
    const h = this.state.hand;
    const hand = h.hands[seat]!;
    const added = hand[idx]!;
    hand.splice(idx, 1);
    const pon = h.melds[seat]!.find((m) => m.type === 'pon' && m.low === kind)!;
    pon.type = 'minkan';
    pon.tiles = [kind, kind, kind, kind];
    pon.aka = (pon.aka ?? 0) + (added.red ? 1 : 0);
    this.checkSuukaikan();
    h.firstGoAround = false;
    h.ippatsu = [false, false, false, false];
    const held = this.revealHeldKanDora(); // a kan right after a kan shows the earlier one
    const rt = this.wall.drawRinshan();
    this.wall.holdKanDora(); // this kan's dora waits for the discard
    hand.push(rt);
    sortHand(hand);
    h.drawn = rt;
    h.turn = seat;
    h.sub = 'action';
    h.rinshan = true;
    h.pendingKanDora = true;
    h.lastDiscard = null;
    this.pendingKakan = null;
    return [...held, { type: 'draw', seat, tile: rt }];
  }

  // ---- wins ----

  private doTsumo(seat: number): GameEvent[] {
    const h = this.state.hand;
    if (h.sub !== 'action' || h.turn !== seat || !h.drawn) throw new Error('cannot tsumo');
    const score = this.scoreFor(seat, h.drawn.kind, h.drawn.red, true);
    if (!score.agari) throw new Error('not a winning hand');
    const deltas = SEATS.map(() => 0);
    const p = score.payments;
    for (const o of SEATS) {
      if (o === seat) continue;
      if (o === this.state.dealer) deltas[o]! -= p.tsumoDealer ?? p.tsumoEach ?? 0;
      else deltas[o]! -= p.tsumoEach ?? 0;
    }
    deltas[seat]! = -deltas.reduce((a, b) => a + b, 0);
    this.applyPaoTsumo(seat, score, deltas);
    const honbaPoints = this.state.honba * 300;
    const handPoints = deltas[seat]! - honbaPoints;
    deltas[seat]! += this.state.riichiSticks * 1000;
    const win: WinInfo = {
      seat,
      from: seat,
      tsumo: true,
      score,
      handPoints,
      honbaPoints,
      stickPoints: this.state.riichiSticks * 1000,
      ura: h.riichi[seat] ? this.wall.uraIndicators() : [],
      concealed: h.hands[seat]!.filter((t) => t.id !== h.drawn!.id).map((t) => ({ kind: t.kind, red: t.red })),
      winTile: { kind: h.drawn.kind, red: h.drawn.red },
      melds: h.melds[seat]!,
    };
    return this.endHand({
      type: 'win',
      wins: [win],
      deltas,
      renchan: seat === this.state.dealer,
    });
  }

  private canKyuushu(seat: number): boolean {
    const h = this.state.hand;
    if (h.sub !== 'action' || h.turn !== seat || !h.drawn) return false;
    if (!h.firstGoAround || h.discardCount[seat]! !== 0 || h.melds[seat]!.length > 0) return false;
    const counts = countsOf(h.hands[seat]!.map((t) => t.kind));
    let distinct = 0;
    for (const k of YAOCHUU_KINDS) if (counts[k]! > 0) distinct++;
    return distinct >= 9;
  }

  private doKyuushu(seat: number): GameEvent[] {
    if (!this.canKyuushu(seat)) throw new Error('cannot declare kyuushu kyuuhai');
    return this.endHand(this.abortResult('kyuushu kyuuhai'));
  }

  /** Arm a suukaikan (four-kan) abort when a 4th kan is made by 2+ players. */
  private checkSuukaikan(): void {
    const h = this.state.hand;
    let total = 0;
    const seatsWithKan = new Set<number>();
    for (let s = 0; s < 4; s++) {
      for (const m of h.melds[s]!) {
        if (m.type === 'ankan' || m.type === 'minkan') {
          total++;
          seatsWithKan.add(s);
        }
      }
    }
    if (total === 4 && seatsWithKan.size >= 2) h.pendingAbort = 'four kans';
  }

  /** Suufon renda: all four opening discards are the same wind, uninterrupted. */
  private fourWindAbort(): boolean {
    const h = this.state.hand;
    if (!h.firstGoAround || !h.discardCount.every((c) => c === 1)) return false;
    const firsts = h.discards.map((d) => d[0]);
    if (firsts.some((f) => !f)) return false;
    const k = firsts[0]!.kind;
    if (!isWind(k)) return false;
    return firsts.every((f) => f!.kind === k);
  }

  private ronResult(rons: number[], tile: WallTile, from: number): HandResult {
    const s = this.state;
    const deltas = SEATS.map(() => 0);
    // order winners by nearest to discarder in turn order (gets sticks + honba)
    rons.sort((a, b) => ((a - from + 4) % 4) - ((b - from + 4) % 4));
    const wins: WinInfo[] = [];
    rons.forEach((seat, i) => {
      const nearest = i === 0;
      const score = this.scoreFor(seat, tile.kind, tile.red, false, {
        honba: nearest ? s.honba : 0,
        riichiSticks: nearest ? s.riichiSticks : 0,
      });
      const pay = score.payments.ron ?? 0;
      // this win's own payments (a double ron's results add up to the hand's)
      const own = SEATS.map(() => 0);
      own[from]! -= pay;
      own[seat]! += pay;
      this.applyPaoRon(seat, from, score, pay - (nearest ? s.honba * 300 : 0), nearest ? s.honba * 300 : 0, own);
      if (nearest) own[seat]! += s.riichiSticks * 1000;
      for (const i of SEATS) deltas[i]! += own[i]!;
      const honbaPoints = nearest ? s.honba * 300 : 0;
      wins.push({
        deltas: own,
        seat,
        from,
        tsumo: false,
        score,
        handPoints: pay - honbaPoints,
        honbaPoints,
        stickPoints: nearest ? s.riichiSticks * 1000 : 0,
        ura: this.state.hand.riichi[seat] ? this.wall.uraIndicators() : [],
        concealed: this.state.hand.hands[seat]!.map((t) => ({ kind: t.kind, red: t.red })),
        winTile: { kind: tile.kind, red: tile.red },
        melds: this.state.hand.melds[seat]!,
      });
    });
    const renchan = rons.includes(s.dealer);
    return { type: 'win', wins, deltas, renchan };
  }

  private scoreFor(
    seat: number,
    winKind: number,
    winRed: boolean,
    tsumo: boolean,
    override: Partial<ScoreInput> = {},
  ) {
    const s = this.state;
    const h = s.hand;
    const hand = h.hands[seat]!;
    const concealedKinds = hand.map((t) => t.kind);
    let aka = hand.filter((t) => t.red).length;
    for (const m of h.melds[seat]!) aka += m.aka ?? 0;
    if (!tsumo) {
      concealedKinds.push(winKind);
      if (winRed) aka++;
    }
    // haitei is the last tile of the live wall — a kan replacement draw is rinshan, not haitei
    const haitei = tsumo && this.wall.liveRemaining() === 0 && !h.rinshan;
    const houtei = !tsumo && this.wall.liveRemaining() === 0;
    const input: ScoreInput = {
      concealed: countsOf(concealedKinds),
      melds: h.melds[seat]!,
      winTile: winKind,
      winTileRed: winRed,
      winType: tsumo ? 'tsumo' : 'ron',
      roundWind: s.roundWind,
      seatWind: 27 + ((seat - s.dealer + 4) % 4),
      doraIndicators: this.wall.doraIndicators(),
      uraIndicators: h.riichi[seat] ? this.wall.uraIndicators() : [],
      aka,
      riichi: h.riichi[seat] && !h.doubleRiichi[seat],
      doubleRiichi: h.doubleRiichi[seat],
      ippatsu: h.ippatsu[seat],
      haitei,
      houtei,
      rinshan: tsumo && h.rinshan,
      chankan: !tsumo && (this.pendingKakan !== null || this.pendingAnkan !== null),
      // only on the seat's very first draw, with no call before it
      tenhou: tsumo && h.firstGoAround && seat === s.dealer && h.discardCount[seat] === 0 && h.melds[seat]!.length === 0,
      chiihou: tsumo && h.firstGoAround && seat !== s.dealer && h.discardCount[seat] === 0 && h.melds[seat]!.length === 0,
      honba: s.honba,
      riichiSticks: s.riichiSticks,
      kuitan: s.rules.kuitan,
      doubleYakuman: s.rules.doubleYakuman,
      ...override,
    };
    return scoreHand(input);
  }

  // ---- end of hand ----

  private exhaustiveDraw(): GameEvent[] {
    const s = this.state;
    const h = s.hand;
    const tenpai: number[] = [];
    for (const seat of SEATS) {
      const counts = countsOf(h.hands[seat]!.map((t) => t.kind));
      // karaten (all four of the wait in your own concealed hand) is noten; a wait
      // whose tiles sit in your own kan still counts, as Tenhou's logs show
      if (isTenpai(counts, h.melds[seat]!.length)) tenpai.push(seat);
    }
    const deltas = SEATS.map(() => 0);
    // nagashi mangan: every discard a terminal or honor, none of them called.
    // Paid like a mangan tsumo, instead of the tenpai payments (Tenhou)
    const nagashi = SEATS.filter(
      (seat) =>
        h.discards[seat]!.length > 0 && h.discards[seat]!.every((d) => isYaochuu(d.kind) && d.calledBy === undefined),
    );
    for (const seat of nagashi) {
      for (const o of SEATS) {
        if (o === seat) continue;
        const pay = seat === s.dealer || o === s.dealer ? 4000 : 2000;
        deltas[o]! -= pay;
        deltas[seat]! += pay;
      }
    }
    const t = tenpai.length;
    if (!nagashi.length && t > 0 && t < 4) {
      const each = 3000 / t;
      const notenEach = 3000 / (4 - t);
      for (const seat of SEATS) deltas[seat]! += tenpai.includes(seat) ? each : -notenEach;
    }
    const renchan = tenpai.includes(s.dealer);
    const tenpaiHands = tenpai.map((seat) => ({
      seat,
      concealed: h.hands[seat]!.map((t) => ({ kind: t.kind, red: t.red })),
      melds: h.melds[seat]!,
    }));
    return this.endHand({ type: 'draw', wins: [], tenpai, tenpaiHands, deltas, renchan, ...(nagashi.length ? { nagashi } : {}) });
  }

  /** the share of a win's yakuman that someone is liable for (0 if none) */
  private paoShare(seat: number, score: ScoreResult): { liable: number; frac: number } | null {
    const liable = this.state.hand.pao?.[seat] ?? null;
    if (liable === null || !score.yakuman) return null;
    const paoMult = score.yaku
      .filter((y) => y.name === 'Daisangen' || y.name === 'Daisuushii')
      .reduce((n, y) => n + y.han / 13, 0);
    if (!paoMult) return null;
    return { liable, frac: paoMult / score.yakuman };
  }

  /** tsumo under pao: the liable seat pays the pao yakuman for everyone (honba stays with each payer) */
  private applyPaoTsumo(seat: number, score: ScoreResult, deltas: number[]): void {
    const p = this.paoShare(seat, score);
    if (!p) return;
    let moved = 0;
    const honbaEach = this.state.honba * 100;
    for (const o of SEATS) {
      if (o === seat) continue;
      const handPart = -deltas[o]! - honbaEach;
      const share = Math.round((handPart * p.frac) / 100) * 100;
      deltas[o]! += share + honbaEach; // refunded, honba included…
      moved += share + honbaEach;
    }
    deltas[p.liable]! -= moved; // …and paid by the liable seat (the honba too)
  }

  /** ron under pao: the liable seat and the discarder split the pao yakuman */
  private applyPaoRon(seat: number, from: number, score: ScoreResult, handPart: number, honba: number, deltas: number[]): void {
    const p = this.paoShare(seat, score);
    if (!p || p.liable === from) return;
    // the pao yakuman is split; the honba is on the liable seat
    const half = Math.round((handPart * p.frac) / 200) * 100;
    deltas[from]! += half + honba;
    deltas[p.liable]! -= half + honba;
  }

  private abortResult(reason: string): HandResult {
    return { type: 'abort', wins: [], deltas: SEATS.map(() => 0), renchan: true, reason };
  }

  private endHand(result: HandResult): GameEvent[] {
    const s = this.state;
    for (const seat of SEATS) s.scores[seat]! += result.deltas[seat]!;
    // sticks consumed by a win
    if (result.type === 'win') s.riichiSticks = 0;
    s.lastResult = result;
    s.phase = 'hand_end';
    // Stop here so observers can see the result; advanceHand() continues.
    return [{ type: 'hand_end', result }];
  }

  /** Advance to the next hand (or end the match). Only valid at phase 'hand_end'. */
  advanceHand(): GameEvent[] {
    if (this.state.phase !== 'hand_end') return [];
    const result = this.state.lastResult!;
    this.state.lastResult = undefined;
    return this.advance(result);
  }

  /** Advance dealer/round after a hand, or end the game. */
  private advance(result: HandResult): GameEvent[] {
    const s = this.state;
    const dealerKeeps = result.renchan;
    // honba
    if (result.type === 'win') s.honba = dealerKeeps ? s.honba + 1 : 0;
    else s.honba += 1; // draws and aborts bump honba

    const busted = s.scores.some((v) => v < 0);
    let gameOver = s.rules.tobi && busted;
    if (!gameOver) gameOver = this.matchEnds(dealerKeeps, result);

    if (gameOver) {
      s.phase = 'game_end';
      s.standings = this.standings();
      return [{ type: 'game_end', standings: s.standings }];
    }

    if (!dealerKeeps) {
      s.dealer = (s.dealer + 1) % 4;
      s.kyoku += 1;
      if (s.kyoku > 4) {
        s.kyoku = 1;
        s.roundWind += 1; // East -> South -> (extension) West
      }
    }
    return this.startHand();
  }

  /**
   * Tenhou's end-of-match rules, checked after every hand of the last
   * scheduled round (South 4 in a hanchan, East 4 East-only) and of the
   * extension round after it (West / South), where play is sudden death:
   * - the match ends once someone has at least `returnPoints` (30 000) and
   *   the dealer passes; with nobody there, play goes on into the extension,
   *   which ends at its 4th hand regardless;
   * - when the dealer repeats by winning (agari-yame) or by being tenpai at a
   *   draw (tenpai-yame), the match ends if the dealer is outright first —
   *   ties go to the seat nearer the first dealer — with at least 30 000;
   *   otherwise the dealer plays on.
   */
  private matchEnds(dealerKeeps: boolean, result: HandResult): boolean {
    const s = this.state;
    const scheduledLast = s.rules.length === 'hanchan' ? 28 : 27;
    if (s.roundWind < scheduledLast || (s.roundWind === scheduledLast && s.kyoku < 4)) return false;
    const goal = s.rules.returnPoints;
    if (dealerKeeps) {
      const dealerStops =
        (result.type === 'win' || (result.type === 'draw' && (result.tenpai ?? []).includes(s.dealer))) &&
        this.isTop(s.dealer) &&
        s.scores[s.dealer]! >= goal;
      return dealerStops;
    }
    if (s.scores.some((v) => v >= goal)) return true;
    // nobody reached the goal: the extension round, but never past its 4th hand
    const hardEnd = scheduledLast + 1;
    return s.roundWind >= hardEnd && s.kyoku >= 4;
  }

  /** outright first place: ties go to the seat nearer the first dealer (seat 0) */
  private isTop(seat: number): boolean {
    const order = [...SEATS].sort((a, b) => this.state.scores[b]! - this.state.scores[a]! || a - b);
    return order[0] === seat;
  }

  private standings(): Standing[] {
    const s = this.state;
    // leftover riichi sticks go to 1st place
    const order = [...SEATS].sort((a, b) => s.scores[b]! - s.scores[a]! || a - b);
    if (s.riichiSticks > 0) {
      s.scores[order[0]!]! += s.riichiSticks * 1000;
      s.riichiSticks = 0;
    }
    const sorted = [...SEATS].sort((a, b) => s.scores[b]! - s.scores[a]! || a - b);
    // oka: the start→return gap pooled to 1st, so final points are zero-sum
    const oka = ((s.rules.returnPoints - s.rules.startPoints) * 4) / 1000;
    return sorted.map((seat, i) => {
      const raw = (s.scores[seat]! - s.rules.returnPoints) / 1000;
      const finalPoints = raw + s.rules.uma[i]! + (i === 0 ? oka : 0);
      return { seat, score: s.scores[seat]!, placement: i + 1, finalPoints };
    });
  }

  // ---- eligibility helpers ----

  private claimants(from: number, kind: number): Map<number, ClaimKind[]> {
    const h = this.state.hand;
    const map = new Map<number, ClaimKind[]>();
    for (const seat of SEATS) {
      if (seat === from) continue;
      const kinds: ClaimKind[] = [];
      const counts = countsOf(h.hands[seat]!.map((t) => t.kind));
      // ron
      if (this.canWin(seat, kind, false)) kinds.push('ron');
      // pon / daiminkan / chi: not in riichi, and never on the last discard
      // (houtei): only a ron can take the final tile
      if (!h.riichi[seat] && this.wall.liveRemaining() > 0) {
        if (counts[kind]! >= 3 && this.canKan()) kinds.push('daiminkan');
        // a pon needs something other than that kind left to discard (kuikae)
        if (counts[kind]! >= 2 && counts.some((n, k) => n > 0 && k !== kind)) kinds.push('pon');
        // chi: only shimocha (seat right after discarder) and suited
        if (seat === (from + 1) % 4 && isSuited(kind) && this.chiOptions(seat, kind).length > 0) {
          kinds.push('chi');
        }
      }
      if (kinds.length) map.set(seat, kinds);
    }
    return map;
  }

  /** kinds banned for this discard by kuikae (none if that would leave nothing to discard) */
  private kuikaeBan(seat: number): Set<number> {
    const h = this.state.hand;
    if (!h.kuikae?.length || h.turn !== seat || h.drawn) return new Set(); // a kan draw lifts it
    const ban = new Set(h.kuikae);
    return h.hands[seat]!.every((t) => ban.has(t.kind)) ? new Set() : ban;
  }

  private chiOptions(seat: number, kind: number): [number, number][] {
    if (!isSuited(kind)) return [];
    const counts = countsOf(this.state.hand.hands[seat]!.map((t) => t.kind));
    const r = rankOf(kind);
    const base = kind - (r - 1);
    const has = (rr: number) => rr >= 1 && rr <= 9 && counts[base + (rr - 1)]! > 0;
    const opts: [number, number][] = [];
    if (has(r - 2) && has(r - 1)) opts.push([base + (r - 3), base + (r - 2)]);
    if (has(r - 1) && has(r + 1)) opts.push([base + (r - 2), base + r]);
    if (has(r + 1) && has(r + 2)) opts.push([base + r, base + (r + 1)]);
    // a chi that would leave only swap-call (kuikae) tiles to discard isn't offered
    return opts.filter(([a, b]) => {
      const left = counts.slice();
      left[a]!--;
      left[b]!--;
      const ban = new Set(kuikaeKinds('chi', kind, [a, b, kind].sort((x, y) => x - y)));
      return left.some((n, k) => n > 0 && !ban.has(k));
    });
  }

  /** Can `seat` win on `kind` (tsumo if self)? Checks shape, yaku, and furiten for ron. */
  private canWin(seat: number, kind: number, tsumo: boolean, chankan = false): boolean {
    const h = this.state.hand;
    const counts = countsOf(h.hands[seat]!.map((t) => t.kind));
    // cheapest test first: does this tile complete the hand at all? (this runs
    // for every claimant on every discard, so order matters)
    const test = counts.slice();
    if (!tsumo) test[kind]!++;
    if (!isAgari(test, h.melds[seat]!.length)) return false;
    if (!tsumo) {
      // furiten: any wait kind in own discards, or locked
      if (h.furitenLock[seat]) return false;
      if (this.isFuriten(seat, counts)) return false;
    }
    // needs a yaku
    const score = this.scoreFor(seat, kind, false, tsumo, chankan ? { chankan: true } : {});
    return score.agari;
  }

  /**
   * Same-turn furiten: every other seat this tile would complete is locked
   * (until its own next draw; for good in riichi), whether or not it could
   * actually ron — a win withheld for lack of yaku or by furiten still counts
   * as a missed win (Tenhou). A seat that does ron ends the hand anyway, so the
   * lock is set as soon as the tile is out; the claim window already decided
   * who may ron it.
   */
  private lockMissedWins(from: number, kind: number, index: number | null): void {
    const h = this.state.hand;
    this.lockedByTile.clear();
    for (const o of SEATS) {
      if (o === from || h.furitenLock[o]) continue;
      const c = countsOf(h.hands[o]!.map((t) => t.kind));
      c[kind]!++;
      if (isAgari(c, h.melds[o]!.length)) {
        h.furitenLock[o] = true;
        h.furitenBy[o] = index == null ? null : { seat: from, index };
        this.lockedByTile.add(o);
      }
    }
  }

  /** seats the tile now on the table just locked (so blockedWin still names the real reason for it) */
  private lockedByTile = new Set<number>();

  private isFuriten(seat: number, counts: number[]): boolean {
    const h = this.state.hand;
    // a wait is only furiten if it's in our own discards: test just those kinds
    const melds = h.melds[seat]!.length;
    for (const k of new Set(h.discards[seat]!.map((d) => d.kind))) {
      if (counts[k]! >= 4) continue;
      counts[k]!++;
      const waits = isAgari(counts, melds);
      counts[k]!--;
      if (waits) return true;
    }
    return false;
  }

  /**
   * If `seat` is one tile from a complete hand and that tile is currently
   * available — an open discard it could ron, or the tile it just drew — but the
   * win is not offered, explain why (no-yaku or furiten). Returns undefined when
   * no such blocked win exists (including when the win *is* legally offered).
   */
  private blockedWinFor(seat: number): BlockedWin | undefined {
    const s = this.state;
    if (s.phase !== 'playing') return undefined;
    const h = s.hand;

    // Would-be ron: an open discard this seat isn't already allowed to ron.
    if (h.sub === 'claim' && h.claims && h.claims.from !== seat) {
      if (h.claims.eligible.get(seat)?.includes('ron')) return undefined;
      const tile = h.claims.tile;
      const reason = this.winBlockReason(seat, tile.kind, false);
      return reason ? { tile: { kind: tile.kind, red: tile.red, id: tile.id }, tsumo: false, reason } : undefined;
    }

    // Would-be tsumo: the tile just drawn completes the hand but isn't offered.
    if (h.sub === 'action' && h.turn === seat && h.drawn && !this.canWin(seat, h.drawn.kind, true)) {
      const tile = h.drawn;
      const reason = this.winBlockReason(seat, tile.kind, true);
      return reason ? { tile: { kind: tile.kind, red: tile.red, id: tile.id }, tsumo: true, reason } : undefined;
    }

    return undefined;
  }

  /**
   * Why a win on `kind` isn't offerable, assuming it is not already legal.
   * Returns a reason only when the hand is genuinely shape-complete on `kind`.
   * Furiten (ron only) takes precedence; otherwise a complete shape that still
   * can't win must be lacking a yaku.
   */
  private winBlockReason(seat: number, kind: number, tsumo: boolean): 'no-yaku' | 'furiten' | undefined {
    const h = this.state.hand;
    const counts = countsOf(h.hands[seat]!.map((t) => t.kind));
    const test = counts.slice();
    if (!tsumo) test[kind]!++;
    if (!isAgari(test, h.melds[seat]!.length)) return undefined;
    const locked = h.furitenLock[seat] && !this.lockedByTile.has(seat);
    if (!tsumo && (locked || this.isFuriten(seat, counts))) return 'furiten';
    const score = this.scoreFor(seat, kind, false, tsumo);
    return score.agari ? undefined : 'no-yaku';
  }
}
