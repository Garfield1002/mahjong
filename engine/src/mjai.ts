/**
 * Export a game as an mjai event log (the JSON-lines format used by mjai bots,
 * Mortal, mjai-reviewer and log viewers), by replaying its action log.
 *
 * A game here is fully described by (seed, rules, actions): the wall comes
 * from the seed, so replaying the actions reproduces every event exactly.
 */

import { GameEngine } from './game/engine.js';
import type { Action, GameEvent, GameState, HandResult, RuleConfig } from './game/types.js';
import type { Wall } from './wall.js';
import type { CalledMeld } from './types.js';

export type MjaiEvent = { type: string } & Record<string, unknown>;

const HONOR = ['E', 'S', 'W', 'N', 'P', 'F', 'C'];

/** a tile kind in mjai notation: 1m..9m, 1p.., 1s.., E S W N P F C; red fives 5mr/5pr/5sr */
export function toMjaiTile(kind: number, red = false): string {
  if (kind >= 27) return HONOR[kind - 27]!;
  const suit = 'mps'[Math.floor(kind / 9)]!;
  return `${(kind % 9) + 1}${suit}${red ? 'r' : ''}`;
}

const tiles = (ts: { kind: number; red: boolean }[]) => ts.map((t) => toMjaiTile(t.kind, t.red));

/** the tiles a call took from the caller's hand, red fives included */
function consumedOf(meld: CalledMeld, called: { kind: number; red: boolean } | null): string[] {
  const kinds = [...meld.tiles];
  if (called) kinds.splice(kinds.indexOf(called.kind), 1);
  let reds = (meld.aka ?? 0) - (called?.red ? 1 : 0);
  return kinds.map((k) => {
    const red = reds > 0 && k < 27 && k % 9 === 4;
    if (red) reds--;
    return toMjaiTile(k, red);
  });
}

export function toMjaiLog(
  seed: string,
  rules: Partial<RuleConfig>,
  actions: Action[],
  names = ['P1', 'P2', 'P3', 'P4'],
  /** for a game played on scripted walls (GameEngine.withWalls): the same wall source */
  wallFor?: (s: GameState) => Wall,
): MjaiEvent[] {
  const rec = mjaiRecorder(GameEngine.newGame(seed, rules, wallFor), names);
  for (const a of actions) rec.apply(a);
  return rec.events;
}

export interface MjaiRecorder {
  /** every mjai event so far, as an all-seeing observer would log them */
  readonly events: MjaiEvent[];
  /** apply an action to the engine; returns the mjai events it produced */
  apply(action: Action): MjaiEvent[];
}

/**
 * Record a live game as mjai, move by move. Create it on a fresh engine
 * (right after newGame / withWalls) and play through `apply`.
 */
export function mjaiRecorder(eng: GameEngine, names = ['P1', 'P2', 'P3', 'P4']): MjaiRecorder {
  const s = () => eng.getState();
  const out: MjaiEvent[] = [{ type: 'start_game', names }];
  /** the last closed kan logged (actor:kind), to log a robbable one once */
  let lastAnkan = '';
  /** id of each seat's latest draw (for tsumogiri) */
  const lastDraw: (number | null)[] = [null, null, null, null];

  const startKyoku = () => {
    lastAnkan = '';
    const st = s();
    const h = st.hand;
    const drawn = h.drawn;
    out.push({
      type: 'start_kyoku',
      bakaze: HONOR[st.roundWind - 27],
      dora_marker: toMjaiTile(eng.doraIndicatorsForLog()[0]!),
      kyoku: st.kyoku,
      honba: st.honba,
      kyotaku: st.riichiSticks,
      oya: st.dealer,
      scores: [...st.scores],
      // the dealer's 14th tile is its first draw, logged as a tsumo
      tehais: h.hands.map((hand) => tiles(hand.filter((t) => t.id !== drawn?.id))),
    });
  };

  /** mjai's names for abortive draws */
  const ABORT: Record<string, string> = {
    'four riichi': 'suuchariichi',
    'four winds': 'suufonrenda',
    'four kans': 'suukaikan',
    'triple ron': 'sanchaho',
    'kyuushu kyuuhai': 'kyushukyuhai',
  };

  const endHand = (r: HandResult) => {
    const st = s();
    if (r.type === 'win') {
      // scores before this hand's payments, so each win shows the scores after it
      const running = st.scores.map((v, i) => v - r.deltas[i]!);
      for (const w of r.wins) {
        const deltas = [0, 0, 0, 0];
        const total = (w.handPoints ?? 0) + (w.honbaPoints ?? 0) + (w.stickPoints ?? 0);
        deltas[w.seat] = total;
        if (w.tsumo) for (let o = 0; o < 4; o++) { if (o !== w.seat) deltas[o] = r.deltas[o]!; }
        else deltas[w.from] = -((w.handPoints ?? 0) + (w.honbaPoints ?? 0));
        const own = r.wins.length === 1 ? [...r.deltas] : w.deltas ? [...w.deltas] : deltas;
        for (let i = 0; i < 4; i++) running[i]! += own[i]!;
        out.push({
          type: 'hora',
          actor: w.seat,
          target: w.from,
          pai: toMjaiTile(w.winTile.kind, w.winTile.red),
          // Mortal/libriichi read ura_markers; the original mjai name is kept too
          ura_markers: (w.ura ?? []).map((k) => toMjaiTile(k)),
          uradora_markers: (w.ura ?? []).map((k) => toMjaiTile(k)),
          hora_tehais: tiles(w.concealed),
          yakus: w.score.yaku.map((y) => [y.name, y.han]),
          fu: w.score.fu,
          fan: w.score.han,
          hora_points: w.score.points,
          deltas: own,
          scores: [...running],
        });
      }
    } else {
      out.push({
        type: 'ryukyoku',
        reason: r.type === 'draw' ? (r.nagashi?.length ? 'nagashimangan' : 'fanpai') : (ABORT[r.reason ?? ''] ?? 'abort'),
        tenpais: [0, 1, 2, 3].map((i) => (r.tenpai ?? []).includes(i)),
        tehais: [0, 1, 2, 3].map((i) => {
          const th = r.tenpaiHands?.find((x) => x.seat === i);
          return th ? tiles(th.concealed) : [];
        }),
        deltas: [...r.deltas],
        scores: [...st.scores],
      });
    }
    out.push({ type: 'end_kyoku' });
  };

  const handle = (evs: GameEvent[]) => {
    for (const ev of evs) {
      const st = s();
      switch (ev.type) {
        case 'hand_start':
          startKyoku();
          break;
        case 'draw':
          lastDraw[ev.seat] = ev.tile.id;
          out.push({ type: 'tsumo', actor: ev.seat, pai: toMjaiTile(ev.tile.kind, ev.tile.red) });
          break;
        case 'discard':
          if (ev.riichi) out.push({ type: 'reach', actor: ev.seat });
          out.push({
            type: 'dahai',
            actor: ev.seat,
            pai: toMjaiTile(ev.tile.kind, ev.tile.red),
            tsumogiri: lastDraw[ev.seat] === ev.tile.id,
          });
          lastDraw[ev.seat] = null;
          break;
        case 'riichi':
          out.push({
            type: 'reach_accepted',
            actor: ev.seat,
            deltas: [0, 1, 2, 3].map((i) => (i === ev.seat ? -1000 : 0)),
            scores: [...st.scores],
          });
          break;
        case 'call': {
          const meld = st.hand.melds[ev.seat]!.at(-1);
          const tile = ev.tile ? { kind: ev.tile.kind, red: ev.tile.red } : null;
          if (ev.kind === 'ankan') {
            const kind = ev.tile!.kind;
            // a closed kan a kokushi could rob is announced when the window opens
            // and again when it completes: log it once
            const key = `${ev.seat}:${kind}`;
            if (lastAnkan === key) break;
            lastAnkan = key;
            const m = st.hand.melds[ev.seat]!.find((x) => x.type === 'ankan' && x.low === kind);
            const reds = m ? m.aka ?? 0 : st.hand.hands[ev.seat]!.filter((t) => t.kind === kind && t.red).length;
            out.push({ type: 'ankan', actor: ev.seat, consumed: [0, 1, 2, 3].map((i) => toMjaiTile(kind, i < reds)) });
          } else if (ev.kind === 'kakan') {
            const kind = ev.tile!.kind;
            const pon = st.hand.melds[ev.seat]!.find((x) => (x.type === 'pon' || x.type === 'minkan') && x.low === kind);
            // the pon's own red fives (the added tile, if red, is `pai`)
            const reds = Math.max(0, (pon?.aka ?? 0) - (pon?.type === 'minkan' && ev.tile!.red ? 1 : 0));
            out.push({
              type: 'kakan',
              actor: ev.seat,
              pai: toMjaiTile(kind, ev.tile!.red),
              consumed: [0, 1, 2].map((i) => toMjaiTile(kind, i < reds)),
            });
          } else if (meld) {
            out.push({
              type: ev.kind,
              actor: ev.seat,
              target: ev.from,
              pai: toMjaiTile(tile!.kind, tile!.red),
              consumed: consumedOf(meld, tile),
            });
          }
          break;
        }
        case 'dora':
          out.push({ type: 'dora', dora_marker: toMjaiTile(ev.indicator) });
          break;
        case 'hand_end':
          endHand(ev.result);
          break;
        case 'game_end':
          out.push({ type: 'end_game', scores: [0, 1, 2, 3].map((i) => ev.standings.find((x) => x.seat === i)!.score) });
          break;
      }
    }
  };

  // the first hand was dealt (and the dealer drew) when the game was created
  startKyoku();
  const first = s().hand.drawn!;
  lastDraw[s().dealer] = first.id;
  out.push({ type: 'tsumo', actor: s().dealer, pai: toMjaiTile(first.kind, first.red) });
  return {
    events: out,
    apply(a: Action): MjaiEvent[] {
      const from = out.length;
      handle(eng.apply(a));
      return out.slice(from);
    },
  };
}
