/**
 * Replay a whole mjai log through the game engine.
 *
 * Each hand's wall is rebuilt from the log (starting hands, every draw, kan
 * replacement tiles, dora and ura indicators), and every logged move is fed to
 * GameEngine.apply() — which only accepts moves its legalActions() offers.
 * Passes are inferred (a claim window nobody used). After each hand the
 * engine's point changes are compared with the log's.
 *
 * So for any mjai log this checks, move by move, that the engine agrees with
 * the game that was played: same legal moves, same draws, same results.
 */

import { GameEngine, Wall, type Action, type GameState, type RuleConfig } from '@mahjong/engine';
import { tileKind, tileRed, type MjaiEvent } from './mjai.js';

export interface HandReplay {
  label: string;
  ok: boolean;
  notes: string[];
}

type Ev = MjaiEvent & Record<string, any>;
const tile = (s: string) => ({ kind: tileKind(s), red: tileRed(s) });
const isKan = (t: string) => t === 'ankan' || t === 'kakan' || t === 'daiminkan';

/** one hand's wall, as recorded */
function scriptOf(seg: Ev[]) {
  const start = seg[0]!;
  const draws: { kind: number; red: boolean }[] = [];
  const rinshan: { kind: number; red: boolean }[] = [];
  const dora = [tileKind(start.dora_marker)];
  let ura: number[] | undefined;
  let kanBy: number | null = null;
  for (const e of seg) {
    if (isKan(e.type)) kanBy = e.actor;
    else if (e.type === 'tsumo') {
      if (kanBy === e.actor) rinshan.push(tile(e.pai));
      else draws.push(tile(e.pai));
      kanBy = null;
    } else if (e.type === 'dora') dora.push(tileKind(e.dora_marker));
    else if (e.type === 'hora' && !ura) {
      const u = (e.ura_markers ?? e.uradora_markers) as string[] | undefined;
      if (u?.length) ura = u.map(tileKind);
    }
  }
  return { hands: (start.tehais as string[][]).map((h) => h.map(tile)), draws, rinshan, dora, ...(ura ? { ura } : {}) };
}

export function replayThroughEngine(events: MjaiEvent[], rules: Partial<RuleConfig> = {}): HandReplay[] {
  const evs = events as Ev[];
  // split into hands
  const segs: Ev[][] = [];
  for (const e of evs) {
    if (e.type === 'start_kyoku') segs.push([e]);
    else if (segs.length && e.type !== 'end_game') segs.at(-1)!.push(e);
  }
  const scripts = segs.map(scriptOf);
  let handIndex = -1;
  const wallFor = (_s: GameState) => {
    handIndex++;
    const sc = scripts[handIndex];
    if (!sc) throw new Error('the log has no more hands');
    return Wall.fromScript(sc, { akaPerSuit: rules.aka ?? 1 });
  };
  const eng = GameEngine.withWalls(rules, wallFor);
  const out: HandReplay[] = [];

  for (const seg of segs) {
    const start = seg[0]!;
    const label = `${start.bakaze}${start.kyoku}-${start.honba}`;
    const notes: string[] = [];
    const st = () => eng.getState();
    const passAll = () => {
      for (const s of eng.pendingClaimants()) eng.apply({ type: 'pass', seat: s });
    };
    /** the engine tile id for a logged tile in `seat`'s hand (the draw first for tsumogiri) */
    const tileId = (seat: number, pai: string, tsumogiri: boolean): number => {
      const t = tile(pai);
      const hand = st().hand.hands[seat]!;
      const drawn = st().hand.drawn;
      if (tsumogiri && drawn && drawn.kind === t.kind) return drawn.id;
      const exact = hand.find((x) => x.kind === t.kind && x.red === t.red);
      const any = exact ?? hand.find((x) => x.kind === t.kind);
      if (!any) throw new Error(`${pai} is not in seat ${seat}'s hand`);
      return any.id;
    };
    // the engine must be at the same hand as the log
    if (st().roundWind !== { E: 27, S: 28, W: 29, N: 30 }[start.bakaze as string] || st().kyoku !== start.kyoku || st().honba !== start.honba) {
      notes.push(`engine is at ${st().roundWind}-${st().kyoku}-${st().honba}, log at ${label}`);
    }
    const riichiNext = [false, false, false, false];
    const logDeltas = [0, 0, 0, 0];
    let failed = false;
    for (let i = 1; i < seg.length && !failed; i++) {
      const e = seg[i]!;
      try {
        switch (e.type) {
          case 'tsumo': {
            if (st().hand.sub === 'claim') passAll();
            const h = st().hand;
            if (h.turn !== e.actor || h.drawn?.kind !== tileKind(e.pai)) {
              notes.push(`draw: log seat ${e.actor} ${e.pai}, engine seat ${h.turn} drew ${h.drawn?.kind}`);
              failed = true;
            }
            break;
          }
          case 'reach':
            riichiNext[e.actor] = true;
            break;
          case 'dahai': {
            if (st().hand.sub === 'claim') passAll();
            const a: Action = { type: 'discard', seat: e.actor, tileId: tileId(e.actor, e.pai, !!e.tsumogiri), ...(riichiNext[e.actor] ? { riichi: true } : {}) };
            riichiNext[e.actor] = false;
            eng.apply(a);
            break;
          }
          case 'chi':
          case 'pon':
          case 'daiminkan': {
            const kinds = (e.consumed as string[]).map(tileKind).sort((x, y) => x - y);
            const a: Action = e.type === 'chi' ? { type: 'chi', seat: e.actor, tiles: [kinds[0]!, kinds[1]!] } : { type: e.type, seat: e.actor };
            eng.apply(a);
            passAll();
            break;
          }
          case 'ankan':
          case 'kakan': {
            if (st().hand.sub === 'claim') passAll();
            const kind = tileKind(e.type === 'kakan' ? e.pai : e.consumed[0]);
            eng.apply({ type: e.type, seat: e.actor, kind });
            break;
          }
          case 'hora': {
            for (let k = 0; k < 4; k++) logDeltas[k]! += e.deltas?.[k] ?? 0;
            if (e.actor === e.target) eng.apply({ type: 'tsumo', seat: e.actor });
            else {
              eng.apply({ type: 'ron', seat: e.actor });
              // a double ron: the next hora is the other winner; otherwise everyone else passed
              if (seg[i + 1]?.type !== 'hora' && st().phase === 'playing') passAll();
            }
            break;
          }
          case 'ryukyoku': {
            for (let k = 0; k < 4; k++) logDeltas[k]! += e.deltas?.[k] ?? 0;
            if (e.reason === 'kyushukyuhai') eng.apply({ type: 'kyuushu', seat: st().hand.turn });
            else if (st().phase === 'playing' && st().hand.sub === 'claim') passAll();
            break;
          }
          case 'end_kyoku': {
            const r = st().lastResult;
            if (st().phase !== 'hand_end' || !r) notes.push(`the hand did not end in the engine (phase ${st().phase})`);
            else if (r.deltas.join() !== logDeltas.join()) notes.push(`deltas: engine ${r.deltas.join()} vs log ${logDeltas.join()}`);
            if (st().phase === 'hand_end') eng.apply({ type: 'advance' });
            break;
          }
        }
      } catch (err) {
        notes.push(`${e.type} ${JSON.stringify({ actor: e.actor, pai: e.pai, consumed: e.consumed })}: ${(err as Error).message}`);
        failed = true;
      }
    }
    out.push({ label, ok: notes.length === 0, notes });
    if (failed) break; // the engine's game has diverged from the log
  }
  return out;
}
