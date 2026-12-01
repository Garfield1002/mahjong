/**
 * Seat an mjai bot (Mortal, mjai-reviewer bots, anything speaking the mjai
 * protocol) at an engine game.
 *
 * - `mjaiRecorder(engine)` (in mjai.ts) turns the live game into mjai events.
 * - `mjaiForSeat(events, seat)` is what that seat's bot may see: the other
 *   players' starting hands and draws become "?".
 * - `mjaiToAction(message, view)` turns the bot's reply into an engine action
 *   (checked against the legal moves), and `actionToMjai` goes the other way.
 *
 * mjai declares riichi in two messages, `reach` then `dahai`: `mjaiToAction`
 * returns 'reach' for the first, and the discard after it carries riichi.
 */
import type { Action, PlayerView } from './game/types.js';
import { toMjaiTile, type MjaiEvent } from './mjai.js';
import { parseMjaiTile } from './tiles.js';

/** the stream a bot in `seat` receives: everything public, plus its own tiles */
export function mjaiForSeat(events: MjaiEvent[], seat: number): MjaiEvent[] {
  return events.map((e) => {
    if (e.type === 'start_game') return { ...e, id: seat };
    if (e.type === 'start_kyoku') {
      return { ...e, tehais: (e.tehais as string[][]).map((h, i) => (i === seat ? h : h.map(() => '?'))) };
    }
    if (e.type === 'tsumo' && e.actor !== seat) return { ...e, pai: '?' };
    return e;
  });
}

type Tile = { kind: number; red: boolean; id: number };
const mj = (t: { kind: number; red: boolean }) => toMjaiTile(t.kind, t.red);

/** the hand tiles a call gives up (red fives only when chosen, or unavoidable) */
function consumedFor(hand: Tile[], kinds: number[], red: boolean): Tile[] {
  const left = [...hand];
  return kinds.map((k) => {
    const same = left.filter((t) => t.kind === k).sort((a, b) => (red ? Number(b.red) - Number(a.red) : Number(a.red) - Number(b.red)));
    const t = same[0]!;
    left.splice(left.indexOf(t), 1);
    return t;
  });
}

/** an engine action as the mjai message(s) a bot in that seat would send */
export function actionToMjai(a: Action, view: PlayerView): MjaiEvent[] {
  if (a.type === 'advance') return [];
  const me = view.seats[view.you]!;
  const hand = (me.hand ?? []) as Tile[];
  const actor = a.seat;
  switch (a.type) {
    case 'discard': {
      const t = hand.find((x) => x.id === a.tileId)!;
      const dahai = { type: 'dahai', actor, pai: mj(t), tsumogiri: me.drawnId === a.tileId };
      return a.riichi ? [{ type: 'reach', actor }, dahai] : [dahai];
    }
    case 'tsumo': {
      const t = hand.find((x) => x.id === me.drawnId)!;
      return [{ type: 'hora', actor, target: actor, pai: mj(t) }];
    }
    case 'ron':
      return [{ type: 'hora', actor, target: view.claim!.from, pai: mj(view.claim!.tile) }];
    case 'pon':
    case 'chi':
    case 'daiminkan': {
      const c = view.claim!;
      const kinds = a.type === 'chi' ? [...a.tiles] : a.type === 'pon' ? [c.tile.kind, c.tile.kind] : [c.tile.kind, c.tile.kind, c.tile.kind];
      const used = consumedFor(hand, kinds, a.type !== 'daiminkan' && !!a.red);
      return [{ type: a.type, actor, target: c.from, pai: mj(c.tile), consumed: used.map(mj) }];
    }
    case 'ankan':
      return [{ type: 'ankan', actor, consumed: hand.filter((t) => t.kind === a.kind).map(mj) }];
    case 'kakan': {
      const added = hand.find((t) => t.kind === a.kind)!;
      const pon = me.melds.find((m) => m.type === 'pon' && m.low === a.kind);
      const reds = Math.max(0, pon?.aka ?? 0);
      return [{ type: 'kakan', actor, pai: mj(added), consumed: [0, 1, 2].map((i) => toMjaiTile(a.kind, i < reds)) }];
    }
    case 'kyuushu':
      return [{ type: 'ryukyoku', actor }];
    case 'pass':
      return [{ type: 'none' }];
  }
}

const sameAction = (a: Action, b: Action) => JSON.stringify(a) === JSON.stringify(b);

/**
 * A bot's mjai reply as an engine action, taken from `view.legal` (so it is
 * always a legal move), or 'reach' for the first half of a riichi. `reached`
 * says the bot sent `reach` just before this discard. Throws on a move that
 * isn't legal.
 */
export function mjaiToAction(msg: MjaiEvent, view: PlayerView, reached = false): Action | 'reach' {
  const me = view.seats[view.you]!;
  const hand = (me.hand ?? []) as Tile[];
  const legal = view.legal;
  const seat = view.you;
  const pick = (want: Action): Action => {
    const hit = legal.find((a) => sameAction(a, want));
    if (!hit) throw new Error(`mjai ${msg.type}: not a legal move here`);
    return hit;
  };
  const tile = (s: unknown) => parseMjaiTile(String(s));
  const consumedKinds = () => (msg.consumed as string[]).map((c) => tile(c).kind).sort((x, y) => x - y);
  const usesRed = () => (msg.consumed as string[]).some((c) => tile(c).red);
  switch (msg.type) {
    case 'none': {
      const pass = legal.find((a) => a.type === 'pass');
      if (!pass) throw new Error('mjai none: nothing to pass');
      return pass;
    }
    case 'reach':
      if (!legal.some((a) => a.type === 'discard' && a.riichi)) throw new Error('mjai reach: riichi is not possible');
      return 'reach';
    case 'dahai': {
      const t = tile(msg.pai);
      const drawn = hand.find((x) => x.id === me.drawnId);
      const fromDraw = msg.tsumogiri !== false && drawn && drawn.kind === t.kind && drawn.red === t.red;
      const chosen = fromDraw
        ? drawn
        : hand.find((x) => x.kind === t.kind && x.red === t.red && x.id !== me.drawnId) ?? hand.find((x) => x.kind === t.kind && x.red === t.red);
      if (!chosen) throw new Error(`mjai dahai: ${String(msg.pai)} is not in the hand`);
      // legal lists a discard once, flagged riichi when it may also declare it
      const offer = legal.find((a) => a.type === 'discard' && a.tileId === chosen.id);
      if (!offer || (reached && !(offer as { riichi?: boolean }).riichi)) throw new Error('mjai dahai: not a legal move here');
      return { type: 'discard', seat, tileId: chosen.id, ...(reached ? { riichi: true } : {}) };
    }
    case 'chi': {
      const k = consumedKinds();
      const base: Action = { type: 'chi', seat, tiles: [k[0]!, k[1]!] };
      const red: Action = { ...base, red: true };
      return usesRed() && legal.some((a) => sameAction(a, red)) ? red : pick(base);
    }
    case 'pon': {
      const red: Action = { type: 'pon', seat, red: true };
      return usesRed() && legal.some((a) => sameAction(a, red)) ? red : pick({ type: 'pon', seat });
    }
    case 'daiminkan':
      return pick({ type: 'daiminkan', seat });
    case 'ankan':
      return pick({ type: 'ankan', seat, kind: consumedKinds()[0]! });
    case 'kakan':
      return pick({ type: 'kakan', seat, kind: tile(msg.pai).kind });
    case 'hora':
      return pick(msg.target === msg.actor || (view.sub === 'action' && view.turn === seat) ? { type: 'tsumo', seat } : { type: 'ron', seat });
    case 'ryukyoku':
      return pick({ type: 'kyuushu', seat });
    default:
      throw new Error(`mjai: unknown reply ${msg.type}`);
  }
}
