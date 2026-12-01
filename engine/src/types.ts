/** Shared engine types for hand decomposition, melds, and scoring. */

export type MeldType = 'shuntsu' | 'kotsu' | 'kantsu' | 'pair';

/** A called (open or closed-kan) meld in the player's hand. */
export interface CalledMeld {
  type: 'chi' | 'pon' | 'ankan' | 'minkan';
  /** sorted kinds in the meld (chi: 3 consecutive; pon: 3 same; kan: 4 same) */
  tiles: number[];
  /** lowest kind (useful for shuntsu) */
  low: number;
  /** red fives contained in this meld */
  aka?: number;
  /** seat the called tile was taken from (absolute); undefined for a concealed ankan */
  from?: number;
  /** kind of the called tile, so the display can show it sideways */
  takenKind?: number;
}

/** One element of a decomposed winning hand. */
export interface DecompPart {
  type: MeldType;
  /** lowest kind for shuntsu, the kind for kotsu/kantsu/pair */
  tile: number;
  /** true if this part came from a called meld (not concealed) */
  open: boolean;
  /** true for a closed kan */
  closedKan?: boolean;
}

export type WinType = 'ron' | 'tsumo';

export interface Yaku {
  name: string;
  /** han value (for a fully-open hand where it differs, this is already adjusted) */
  han: number;
  /** true for yakuman (han field then counts yakuman multiples via `han`=13 each) */
  yakuman?: boolean;
}

export interface ScoreInput {
  /** concealed tiles as length-34 counts, INCLUDING the winning tile */
  concealed: number[];
  /** called melds (open or closed kan) */
  melds: CalledMeld[];
  /** the winning tile kind */
  winTile: number;
  /** was the winning tile a red five? */
  winTileRed?: boolean;
  winType: WinType;

  /** round wind kind (27=E,28=S,29=W,30=N) */
  roundWind: number;
  /** seat wind kind */
  seatWind: number;

  /** dora indicator kinds (not the dora themselves) */
  doraIndicators: number[];
  /** ura-dora indicator kinds (empty unless riichi) */
  uraIndicators?: number[];
  /** total red fives across concealed + melds */
  aka?: number;

  // situational flags
  riichi?: boolean;
  doubleRiichi?: boolean;
  ippatsu?: boolean;
  menzenTsumo?: boolean; // derived if omitted
  haitei?: boolean; // last tile tsumo
  houtei?: boolean; // last discard ron
  rinshan?: boolean; // after a kan
  chankan?: boolean; // robbing a kan
  tenhou?: boolean; // dealer tsumo on first draw
  chiihou?: boolean; // non-dealer tsumo on first draw

  /** honba sticks (300 each at ron, 100 each player at tsumo) */
  honba?: number;
  /** riichi deposit sticks on the table (1000 each) going to the winner */
  riichiSticks?: number;

  /** rules */
  kuitan?: boolean; // open tanyao allowed (default true, Tenhou toggle)
  /** the special waits (kokushi 13-wait, suuankou tanki, junsei chuuren) and daisuushii
   *  count double. Off on Tenhou (one yakuman each; separate yakuman still add up). */
  doubleYakuman?: boolean;
}

export interface ScoreResult {
  agari: boolean;
  yaku: Yaku[];
  han: number;
  fu: number;
  /** yakuman multiple (0 if none) */
  yakuman: number;
  /** points the winner receives in total (excluding honba/riichi-stick note below is included) */
  points: number;
  /** breakdown of payments */
  payments: Payments;
  /** true if dealer won */
  dealer: boolean;
  /** human label like "Mangan", "Haneman", "" */
  limit: string;
}

export interface Payments {
  /** ron: amount paid by the discarder (includes honba). tsumo: 0 */
  ron?: number;
  /** tsumo: amount each non-dealer pays (includes honba share) */
  tsumoEach?: number;
  /** tsumo (non-dealer winner): amount the dealer pays */
  tsumoDealer?: number;
  /** riichi sticks collected */
  riichiSticks: number;
}
