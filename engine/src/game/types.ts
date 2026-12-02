/** Game-flow types: rules, state, actions, and emitted events. */

import type { WallTile } from '../wall.js';
import type { CalledMeld, ScoreResult } from '../types.js';

export interface RuleConfig {
  /** red fives per suit */
  aka: number;
  /** open tanyao allowed */
  kuitan: boolean;
  startPoints: number;
  returnPoints: number;
  /** placement bonuses applied at game end, 1st..4th */
  uma: [number, number, number, number];
  /** 'tonpuusen' = East only, 'hanchan' = East + South */
  length: 'tonpuusen' | 'hanchan';
  /** end the game immediately when anyone goes below 0 */
  tobi: boolean;
  /** special-wait yakuman (kokushi 13-wait, suuankou tanki, junsei chuuren) and daisuushii
   *  count double; Tenhou: no */
  doubleYakuman: boolean;
}

export const DEFAULT_RULES: RuleConfig = {
  aka: 1,
  kuitan: true,
  startPoints: 25000,
  returnPoints: 30000,
  uma: [20, 10, -10, -20],
  length: 'hanchan',
  tobi: true,
  doubleYakuman: false,
};

export interface Discard {
  kind: number;
  red: boolean;
  tsumogiri: boolean;
  /** true if this discard was the riichi declaration tile */
  riichi: boolean;
  /** seat that called this tile, if any (so it can be shown sideways / removed from pond) */
  calledBy?: number;
}

export type Phase = 'playing' | 'hand_end' | 'game_end';
/** What the engine is currently awaiting. */
export type SubPhase = 'action' | 'claim';

export interface HandState {
  /** concealed tiles per seat, sorted by kind (includes the just-drawn tile) */
  hands: WallTile[][];
  melds: CalledMeld[][];
  discards: Discard[][];
  /** seat whose action we await (during 'action') */
  turn: number;
  sub: SubPhase;
  /** the tile just drawn this turn (for tsumogiri + tsumo), or null after a call */
  drawn: WallTile | null;
  /** the discard currently open for claims */
  lastDiscard: { seat: number; tile: WallTile } | null;
  claims: ClaimState | null;
  riichi: boolean[];
  ippatsu: boolean[];
  doubleRiichi: boolean[];
  /** no call/kan has happened yet this hand (for double riichi / tenhou / chiihou) */
  firstGoAround: boolean;
  /** number of discards each seat has made (double-riichi eligibility) */
  discardCount: number[];
  /** current turn arose from a kan replacement draw */
  rinshan: boolean;
  /** a kan-dora reveal is pending until the next discard resolves (minkan/kakan) */
  pendingKanDora: boolean;
  /** seats that are furiten-locked (passed a ron / riichi furiten) */
  furitenLock: boolean[];
  /** the winning tile each locked seat let go: its place in a pond (null: none there, e.g. a robbed kan) */
  furitenBy: ({ seat: number; index: number } | null)[];
  /** an abortive draw armed by a 4th kan (different players), triggered after the ensuing discard */
  pendingAbort: string | null;
  /** kinds the caller may not discard right after a pon/chi (kuikae / swap-calling) */
  kuikae?: number[];
  /**
   * pao (liability): per seat, the seat that fed the call completing its big
   * three dragons or big four winds; that seat pays for the yakuman
   */
  pao?: (number | null)[];
}

export interface ClaimState {
  /** seat -> the set of claim actions it may make on the open discard */
  eligible: Map<number, ClaimKind[]>;
  /** seat -> its submitted response (undefined until it acts) */
  responses: Map<number, ClaimResponse>;
  /** the tile under claim */
  tile: WallTile;
  /** who discarded it */
  from: number;
}

export type ClaimKind = 'ron' | 'pon' | 'daiminkan' | 'chi';

export interface GameState {
  seed: string;
  rules: RuleConfig;
  scores: number[];
  roundWind: number; // 27 (E) or 28 (S)
  kyoku: number; // 1..4
  honba: number;
  riichiSticks: number;
  dealer: number;
  phase: Phase;
  hand: HandState;
  /** result of the most recently finished hand */
  lastResult?: HandResult;
  /** final standings once phase === 'game_end' */
  standings?: Standing[];
}

export interface HandResult {
  type: 'win' | 'draw' | 'abort';
  /** winners (ron can be multiple); empty for draw/abort */
  wins: WinInfo[];
  /** exhaustive-draw tenpai seats */
  tenpai?: number[];
  /** abortive draw: why (four riichi, four winds, four kans, triple ron, kyuushu kyuuhai) */
  reason?: string;
  /** exhaustive draw: seats that made nagashi mangan (paid instead of tenpai payments) */
  nagashi?: number[];
  /** exhaustive draw: the tenpai hands, shown face up */
  tenpaiHands?: { seat: number; concealed: { kind: number; red: boolean }[]; melds: CalledMeld[] }[];
  /** per-seat score delta applied by this hand */
  deltas: number[];
  renchan: boolean;
}

export interface WinInfo {
  seat: number;
  from: number; // discarder, or seat itself for tsumo
  tsumo: boolean;
  score: ScoreResult;
  /** the winning hand for display: concealed tiles (sorted), the winning tile, and melds */
  concealed: { kind: number; red: boolean }[];
  winTile: { kind: number; red: boolean };
  melds: CalledMeld[];
  /** what the total is made of: the hand itself, the honba bonus, the riichi sticks collected */
  /** this win's own point changes (for a double ron, each win's share of the hand's) */
  deltas?: number[];
  handPoints?: number;
  honbaPoints?: number;
  stickPoints?: number;
  /** ura-dora indicators, revealed for a riichi winner (empty otherwise) */
  ura?: number[];
}

export interface Standing {
  seat: number;
  score: number;
  placement: number; // 1..4
  /** final points after uma/oka (in thousands, as the usual +X scoring) */
  finalPoints: number;
}

// ---- actions (player intents) ----

export type Action =
  | { type: 'discard'; seat: number; tileId: number; riichi?: boolean }
  | { type: 'tsumo'; seat: number }
  | { type: 'kyuushu'; seat: number }
  | { type: 'ankan'; seat: number; kind: number }
  | { type: 'kakan'; seat: number; kind: number }
  | { type: 'ron'; seat: number }
  /** `red`: use your red five (only offered when you hold both a red and a plain one) */
  | { type: 'pon'; seat: number; red?: boolean }
  | { type: 'daiminkan'; seat: number }
  | { type: 'chi'; seat: number; tiles: [number, number]; red?: boolean }
  | { type: 'pass'; seat: number }
  | { type: 'advance' };

export type ClaimResponse =
  | { type: 'ron' }
  | { type: 'pon'; red?: boolean }
  | { type: 'daiminkan' }
  | { type: 'chi'; tiles: [number, number]; red?: boolean }
  | { type: 'pass' };

// ---- redacted per-seat view (what one client is allowed to see) ----

export interface TileView {
  kind: number;
  red: boolean;
  id: number;
}

export interface SeatView {
  seat: number;
  name: string;
  score: number;
  handCount: number;
  melds: CalledMeld[];
  discards: Discard[];
  riichi: boolean;
  /** present only for the viewer's own seat */
  hand?: TileView[];
  /** id of the just-drawn tile, for the viewer */
  drawnId?: number;
}

export interface ClaimView {
  tile: TileView;
  from: number;
  kinds: ClaimKind[];
}

/**
 * Explains why a win that is *shape-complete* on an available tile is not being
 * offered to the viewer. The hand would be a valid agari on `tile`, but the win
 * is illegal: either it has no yaku, or the seat is in furiten (ron only).
 * Purely informational — it never makes an otherwise-illegal win legal.
 */
export interface BlockedWin {
  /** the tile that would complete the hand (an open discard, or the just-drawn tile) */
  tile: TileView;
  /** whether that tile is the viewer's own draw (would-be tsumo) or a discard (would-be ron) */
  tsumo: boolean;
  reason: 'no-yaku' | 'furiten';
}

export interface PlayerView {
  you: number;
  phase: Phase;
  roundWind: number;
  kyoku: number;
  honba: number;
  riichiSticks: number;
  dealer: number;
  turn: number;
  /**
   * 'action': `turn` is to draw/discard; 'claim': you may call the tile on the
   * table (see `claim`); 'wait': someone else is deciding on a discard. Seats
   * that can't call see 'wait' — never whether anyone can pon, chi or ron.
   */
  sub: SubPhase | 'wait';
  seats: SeatView[];
  doraIndicators: number[];
  wallRemaining: number;
  legal: Action[];
  claim?: ClaimView;
  /** why a shape-complete win on an available tile isn't offered (no-yaku / furiten) */
  blockedWin?: BlockedWin;
  /** you can't ron for now: you let a winning tile go by (until your next draw; in riichi, for the hand) */
  furitenLock?: boolean;
  /** …and the tile that did it, where it lies (a pond and its index) */
  furitenBy?: { seat: number; index: number };
  lastResult?: HandResult;
  standings?: Standing[];
}

// ---- events (what observers learn) ----

export type GameEvent =
  | { type: 'hand_start'; dealer: number; roundWind: number; kyoku: number; honba: number; dora: number }
  | { type: 'draw'; seat: number; tile: WallTile }
  | { type: 'discard'; seat: number; tile: WallTile; riichi: boolean }
  | { type: 'call'; seat: number; kind: ClaimKind | 'ankan' | 'kakan'; from?: number; tile?: WallTile }
  | { type: 'dora'; indicator: number }
  | { type: 'riichi'; seat: number }
  | { type: 'hand_end'; result: HandResult }
  | { type: 'game_end'; standings: Standing[] };
