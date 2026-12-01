/**
 * Replay mjai game events, reconstruct the full state at every `hora` (win),
 * build a ScoreInput, run the engine scorer, and compare against the logged
 * result. This is the correctness harness for the hand-written scorer.
 */

import {
  scoreHand,
  countsOf,
  type ScoreInput,
  type CalledMeld,
  type ScoreResult,
} from '@mahjong/engine';
import {
  type MjaiEvent,
  type Hora,
  windKind,
  tileKind,
  tileRed,
} from './mjai.js';

interface HeldTile {
  kind: number;
  red: boolean;
}

export interface HoraCheck {
  kyoku: string;
  winner: number;
  winType: 'ron' | 'tsumo';
  engine: ScoreResult;
  expected: {
    fu?: number;
    han?: number;
    deltas?: number[];
  };
  /** comparison outcome */
  fuHanChecked: boolean;
  fuHanMatch: boolean;
  pointsChecked: boolean;
  pointsMatch: boolean;
  notes: string[];
}

interface KyokuState {
  label: string;
  bakaze: number;
  oya: number;
  honba: number;
  kyotaku: number;
  hands: HeldTile[][];
  melds: CalledMeld[][];
  discards: number[][];
  riichi: boolean[];
  ippatsu: boolean[];
  doubleRiichi: boolean[];
  doraIndicators: number[];
  liveRemaining: number;
  pendingRinshan: number | null; // actor who just kan'd
  firstGoAround: boolean; // no calls/discards affecting tenhou/chiihou
  turnDiscards: number; // total discards so far (for double riichi)
  /** the last tile drawn / the last tile out (discard or added kan): libriichi-style
   *  hora events don't name the winning tile, so it's taken from these */
  lastDraw: string;
  lastOut: string;
  /** the last move was an added (or, for kokushi, closed) kan: a ron now is chankan */
  robbable: boolean;
}

function newKyoku(ev: Extract<MjaiEvent, { type: 'start_kyoku' }> & Record<string, any>): KyokuState {
  const hands = ev.tehais.map((h: string[]) =>
    h.map((p) => ({ kind: tileKind(p), red: tileRed(p) })),
  );
  return {
    lastDraw: '',
    lastOut: '',
    robbable: false,
    label: `${ev.bakaze}${ev.kyoku}-${ev.honba}`,
    bakaze: windKind(ev.bakaze),
    oya: ev.oya,
    honba: ev.honba,
    kyotaku: ev.kyotaku,
    hands,
    melds: [[], [], [], []],
    discards: [[], [], [], []],
    riichi: [false, false, false, false],
    ippatsu: [false, false, false, false],
    doubleRiichi: [false, false, false, false],
    doraIndicators: [tileKind(ev.dora_marker)],
    liveRemaining: 70,
    pendingRinshan: null,
    firstGoAround: true,
    turnDiscards: 0,
  };
}

function removeTile(hand: HeldTile[], kind: number, red?: boolean): void {
  // prefer removing a matching red flag when specified
  let idx = -1;
  if (red !== undefined) idx = hand.findIndex((t) => t.kind === kind && t.red === red);
  if (idx < 0) idx = hand.findIndex((t) => t.kind === kind);
  if (idx >= 0) hand.splice(idx, 1);
}

function seatWindOf(actor: number, oya: number): number {
  return 27 + ((actor - oya + 4) % 4);
}

function clearIppatsu(st: KyokuState): void {
  st.ippatsu = [false, false, false, false];
}

/** Process a full game; return a HoraCheck for every hora encountered. */
export function replayGame(events: MjaiEvent[]): HoraCheck[] {
  const checks: HoraCheck[] = [];
  let st: KyokuState | null = null;

  for (const ev of events as Array<MjaiEvent & Record<string, any>>) {
    switch (ev.type) {
      case 'start_kyoku':
        st = newKyoku(ev as any);
        break;

      case 'tsumo': {
        if (!st) break;
        const a = ev.actor as number;
        st.lastDraw = ev.pai;
        st.robbable = false;
        st.hands[a]!.push({ kind: tileKind(ev.pai), red: tileRed(ev.pai) });
        // every draw shortens the live wall — a kan's replacement draw too: the
        // dead wall is topped back up from the live wall's end (so haitei and
        // houtei come one tile sooner per kan)
        st.liveRemaining--;
        break;
      }

      case 'dahai': {
        if (!st) break;
        const a = ev.actor as number;
        st.lastOut = ev.pai;
        st.robbable = false;
        removeTile(st.hands[a]!, tileKind(ev.pai), tileRed(ev.pai));
        st.discards[a]!.push(tileKind(ev.pai));
        st.turnDiscards++;
        // ippatsu ends with the riichi player's next discard (the declaring
        // discard comes before reach_accepted, which grants it)
        st.ippatsu[a] = false;
        // the reacher keeps ippatsu only until their own next draw; clear others' stale ippatsu
        if (st.pendingRinshan !== null && st.pendingRinshan !== a) st.pendingRinshan = null;
        break;
      }

      case 'reach':
        break; // the declaration; stick/line applied at reach_accepted

      case 'reach_accepted': {
        if (!st) break;
        const a = ev.actor as number;
        st.riichi[a] = true;
        st.ippatsu[a] = true;
        st.kyotaku += 1;
        if (st.firstGoAround && st.discards[a]!.length <= 1) st.doubleRiichi[a] = true;
        break;
      }

      case 'chi':
      case 'pon':
      case 'daiminkan': {
        if (!st) break;
        const a = ev.actor as number;
        const consumed: string[] = ev.consumed ?? [];
        for (const c of consumed) removeTile(st.hands[a]!, tileKind(c), tileRed(c));
        const calledKind = tileKind(ev.pai);
        const calledRed = tileRed(ev.pai);
        // remove the called tile from target's discard pile
        if (typeof ev.target === 'number') {
          const d = st.discards[ev.target]!;
          const di = d.lastIndexOf(calledKind);
          if (di >= 0) d.splice(di, 1);
        }
        const kinds = [...consumed.map(tileKind), calledKind].sort((x, y) => x - y);
        const aka = consumed.filter(tileRed).length + (calledRed ? 1 : 0);
        const meld: CalledMeld =
          ev.type === 'chi'
            ? { type: 'chi', tiles: kinds, low: Math.min(...kinds), aka }
            : ev.type === 'pon'
              ? { type: 'pon', tiles: kinds, low: calledKind, aka }
              : { type: 'minkan', tiles: kinds, low: calledKind, aka };
        st.melds[a]!.push(meld);
        clearIppatsu(st);
        st.firstGoAround = false;
        if (ev.type === 'daiminkan') st.pendingRinshan = a;
        break;
      }

      case 'ankan':
      case 'kakan': {
        if (st) st.robbable = true;
        if (st && ev.type === 'kakan') st.lastOut = ev.pai;
        if (st && ev.type === 'ankan') st.lastOut = (ev.consumed as string[])[0]!;
        if (!st) break;
        const a = ev.actor as number;
        const consumed: string[] = ev.consumed ?? [];
        const kind = tileKind(consumed[0] ?? ev.pai);
        if (ev.type === 'ankan') {
          for (const c of consumed) removeTile(st.hands[a]!, tileKind(c), tileRed(c));
          const aka = consumed.filter(tileRed).length;
          st.melds[a]!.push({ type: 'ankan', tiles: [kind, kind, kind, kind], low: kind, aka });
        } else {
          // kakan: upgrade an existing pon to a kan
          removeTile(st.hands[a]!, tileKind(ev.pai ?? consumed[0]!), tileRed(ev.pai ?? ''));
          const pon = st.melds[a]!.find((m) => m.type === 'pon' && m.low === kind);
          if (pon) {
            pon.type = 'minkan';
            pon.tiles = [kind, kind, kind, kind];
            // the added tile may be the red five: it counts as aka like the rest
            if (ev.pai && tileRed(ev.pai)) pon.aka = (pon.aka ?? 0) + 1;
          }
        }
        clearIppatsu(st);
        // any kan ends the first uninterrupted go-around (no double riichi after it)
        st.firstGoAround = false;
        st.pendingRinshan = a;
        break;
      }

      case 'dora':
        if (st) st.doraIndicators.push(tileKind(ev.dora_marker));
        break;

      case 'hora': {
        if (!st) break;
        // no winning tile in the event (libriichi logs): the draw for tsumo, the tile out for ron
        const pai = ev.pai ?? (ev.actor === ev.target ? st.lastDraw : st.lastOut);
        checks.push(buildCheck(st, { ...ev, pai } as Hora));
        // double ron: honba and riichi sticks go only to the first winner listed
        // (the one nearest the discarder)
        st.honba = 0;
        st.kyotaku = 0;
        break;
      }

      default:
        break;
    }
  }
  return checks;
}

function buildCheck(st: KyokuState, ev: Hora): HoraCheck {
  const actor = ev.actor;
  const winType: 'ron' | 'tsumo' = ev.actor === ev.target ? 'tsumo' : 'ron';

  const hand = st.hands[actor]!;
  const concealedKinds = hand.map((t) => t.kind);
  let aka = hand.filter((t) => t.red).length;
  for (const m of st.melds[actor]!) aka += m.aka ?? 0;

  const winKind = tileKind(ev.pai);
  if (winType === 'ron') {
    concealedKinds.push(winKind);
    if (tileRed(ev.pai)) aka++;
  }

  const rinshan = winType === 'tsumo' && st.pendingRinshan === actor;
  // a kan's replacement draw is never haitei, even when it empties the live wall
  const haitei = winType === 'tsumo' && st.liveRemaining === 0 && !rinshan;
  const chankan = winType === 'ron' && st.robbable;
  // a win on your very first draw, before any call or kan: tenhou (dealer) / chiihou
  const firstDraw = winType === 'tsumo' && st.firstGoAround && st.discards[actor]!.length === 0;
  const houtei = winType === 'ron' && st.liveRemaining === 0 && !chankan;

  const input: ScoreInput = {
    concealed: countsOf(concealedKinds),
    melds: st.melds[actor]!,
    winTile: winKind,
    winTileRed: tileRed(ev.pai),
    winType,
    roundWind: st.bakaze,
    seatWind: seatWindOf(actor, st.oya),
    doraIndicators: st.doraIndicators,
    uraIndicators: (ev.uradora_markers ?? (ev as { ura_markers?: string[] }).ura_markers ?? []).map(tileKind),
    aka,
    riichi: st.riichi[actor] && !st.doubleRiichi[actor],
    doubleRiichi: st.doubleRiichi[actor],
    ippatsu: st.ippatsu[actor],
    haitei,
    houtei,
    rinshan,
    chankan,
    tenhou: firstDraw && actor === st.oya,
    chiihou: firstDraw && actor !== st.oya,
    honba: st.honba,
    riichiSticks: st.kyotaku,
    kuitan: true,
  };

  const engine = scoreHand(input);

  const expHan = ev.han ?? ev.fan;
  const deltas = ev.deltas ?? ev.sc;
  const notes: string[] = [];

  const fuHanChecked = ev.fu !== undefined && expHan !== undefined;
  const fuHanMatch = fuHanChecked && engine.fu === ev.fu && engine.han === expHan;
  if (fuHanChecked && !fuHanMatch) {
    notes.push(`fu/han: engine ${engine.han}han/${engine.fu}fu vs log ${expHan}han/${ev.fu}fu`);
  }

  // points check via winner delta (best-effort; strips nothing for honba=0/kyotaku=0 fixtures)
  let pointsChecked = false;
  let pointsMatch = false;
  if (deltas && deltas[actor] !== undefined) {
    pointsChecked = true;
    pointsMatch = engine.points === deltas[actor];
    if (!pointsMatch) {
      notes.push(`points: engine ${engine.points} vs log delta ${deltas[actor]}`);
    }
  }

  return {
    kyoku: st.label,
    winner: actor,
    winType,
    engine,
    expected: { fu: ev.fu, han: expHan, deltas },
    fuHanChecked,
    fuHanMatch,
    pointsChecked,
    pointsMatch,
    notes,
  };
}
