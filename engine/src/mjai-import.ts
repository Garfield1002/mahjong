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

import { GameEngine } from './game/engine.js';
import type { Action, GameState, RuleConfig } from './game/types.js';
import { Wall } from './wall.js';
import { parseMjaiTile } from './tiles.js';
import type { MjaiEvent } from './mjai.js';

const tileKind = (s: string) => parseMjaiTile(s).kind;
const tileRed = (s: string) => parseMjaiTile(s).red;

export interface HandReplay {
  label: string;
  ok: boolean;
  notes: string[];
  /** on the log's last hand, when the log has end_game: does the engine end the match there too? */
  matchEnds?: boolean;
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

/**
 * The rules a log was played under, as far as the log shows. Red fives: the
 * most copies of one red five dealt or drawn in a single hand (each physical
 * tile enters play once per hand), so 0 when none ever shows; `aka_flag` in
 * start_game wins when present. Length: always hanchan (see below).
 */
export function inferRules(events: MjaiEvent[]): Partial<RuleConfig> {
  let aka = 0;
  let count: Record<string, number> = {};
  let akaFlag: boolean | undefined;
  const add = (t: unknown) => {
    if (typeof t === 'string' && t.endsWith('r')) aka = Math.max(aka, Math.min(2, (count[t] = (count[t] ?? 0) + 1)));
  };
  for (const e of events as Ev[]) {
    if (e.type === 'start_game' && typeof e.aka_flag === 'boolean') akaFlag = e.aka_flag;
    if (e.type === 'start_kyoku') {
      count = {};
      for (const h of e.tehais as string[][]) h.forEach(add);
    } else if (e.type === 'tsumo') add(e.pai);
  }
  // aka_flag (libriichi/Tenhou converters): red fives on = one per suit, as on Tenhou
  if (akaFlag !== undefined) aka = akaFlag ? Math.max(1, aka) : 0;
  // Length is always replayed as a hanchan: the two differ only in when the
  // match ends, and the replay stops where the log does — while guessing
  // "East-only" from a log that ends in East goes wrong on truncated logs
  // (real archives have them).
  return { aka, length: 'hanchan' };
}

export function replayThroughEngine(events: MjaiEvent[], rules: Partial<RuleConfig> = inferRules(events)): HandReplay[] {
  const evs = events as Ev[];
  // a log seen from one seat ("?" for others' tiles) has no walls to rebuild
  if (evs.some((e) => e.type === 'start_kyoku' && (e.tehais as string[][]).some((h) => h.includes('?')))) {
    throw new Error("this log hides other players' tiles (\"?\"): only a full log can be replayed through the engine");
  }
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
    // past the log's last hand (checking whether the match goes on): any wall
    if (!sc) return Wall.build(`after-the-log-${handIndex}`, { akaPerSuit: rules.aka ?? 1 });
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
      for (const s of eng.pendingClaimants()) apply({ type: 'pass', seat: s });
    };
    /** the engine tile id for a logged tile in `seat`'s hand (the draw first for tsumogiri) */
    const tileId = (seat: number, pai: string, tsumogiri: boolean | undefined): number => {
      const t = tile(pai);
      const hand = st().hand.hands[seat]!;
      const drawn = st().hand.drawn;
      if (tsumogiri && drawn && drawn.kind === t.kind) return drawn.id;
      // no tsumogiri flag (some converters omit it): the drawn tile when it is this exact tile
      if (tsumogiri === undefined && drawn && drawn.kind === t.kind && drawn.red === t.red) return drawn.id;
      const exact = hand.find((x) => x.kind === t.kind && x.red === t.red);
      const any = exact ?? hand.find((x) => x.kind === t.kind);
      if (!any) throw new Error(`${pai} is not in seat ${seat}'s hand`);
      return any.id;
    };
    // the engine must be at the same hand as the log
    if (st().roundWind !== { E: 27, S: 28, W: 29, N: 30 }[start.bakaze as string] || st().kyoku !== start.kyoku || st().honba !== start.honba) {
      notes.push(`engine is at ${st().roundWind}-${st().kyoku}-${st().honba}, log at ${label}`);
    }
    if (Array.isArray(start.scores) && st().scores.join() !== start.scores.join()) {
      notes.push(`scores at the start: engine ${st().scores.join()} vs log ${start.scores.join()}`);
    }
    if (typeof start.kyotaku === 'number' && st().riichiSticks !== start.kyotaku) {
      notes.push(`riichi sticks at the start: engine ${st().riichiSticks} vs log ${start.kyotaku}`);
    }
    // dora reveals: by the time the log shows a move, the engine must have turned
    // over exactly as many kan dora as the log has (catches a dora shown early or late)
    let engDora = 0;
    let logDora = 0;
    const apply = (a: Action) => {
      for (const ev of eng.apply(a)) if (ev.type === 'dora') engDora++;
    };
    const riichiNext = [false, false, false, false];
    const logDeltas = [0, 0, 0, 0];
    const hasDeltas = seg.some((e) => (e.type === 'hora' || e.type === 'ryukyoku') && Array.isArray(e.deltas));
    let failed = false;
    for (let i = 1; i < seg.length && !failed; i++) {
      const e = seg[i]!;
      try {
        // a move by the next player means everyone passed the open claim
        if (['tsumo', 'dahai', 'ankan', 'kakan'].includes(e.type) && st().phase === 'playing' && st().hand.sub === 'claim') passAll();
        // (a dahai is checked after it is applied: an open kan's dora turns over
        // with that discard and the log shows it just before)
        if (e.type === 'dora') logDora++;
        // (nor a kan: a closed kan turns over an earlier open kan's dora, which the
        // log may show just before it — the replacement draw right after is checked)
        else if (['tsumo', 'chi', 'pon', 'daiminkan', 'end_kyoku'].includes(e.type) && engDora !== logDora) {
          notes.push(`${e.type} #${i}: the engine has revealed ${engDora} kan dora, the log ${logDora}`);
          failed = true;
          break;
        }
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
            const a: Action = { type: 'discard', seat: e.actor, tileId: tileId(e.actor, e.pai, e.tsumogiri as boolean | undefined), ...(riichiNext[e.actor] ? { riichi: true } : {}) };
            riichiNext[e.actor] = false;
            apply(a);
            if (engDora !== logDora) {
              notes.push(`dahai #${i}: the engine has revealed ${engDora} kan dora, the log ${logDora}`);
              failed = true;
            }
            break;
          }
          case 'chi':
          case 'pon':
          case 'daiminkan': {
            const kinds = (e.consumed as string[]).map(tileKind).sort((x, y) => x - y);
            let a: Action = e.type === 'chi' ? { type: 'chi', seat: e.actor, tiles: [kinds[0]!, kinds[1]!] } : { type: e.type, seat: e.actor };
            // the caller gave up a red five: say so when it was a choice
            if ((e.type === 'chi' || e.type === 'pon') && (e.consumed as string[]).some((t) => tileRed(t))) {
              const withRed = { ...a, red: true } as Action;
              if (eng.isOffered(withRed)) a = withRed;
            }
            apply(a);
            passAll();
            break;
          }
          case 'ankan':
          case 'kakan': {
            if (st().hand.sub === 'claim') passAll();
            const kind = tileKind(e.type === 'kakan' ? e.pai : e.consumed[0]);
            apply({ type: e.type, seat: e.actor, kind });
            break;
          }
          case 'hora': {
            for (let k = 0; k < 4; k++) logDeltas[k]! += e.deltas?.[k] ?? 0;
            if (e.actor === e.target) apply({ type: 'tsumo', seat: e.actor });
            else {
              apply({ type: 'ron', seat: e.actor });
              // a double ron: the next hora is the other winner; otherwise everyone else passed
              if (seg[i + 1]?.type !== 'hora' && st().phase === 'playing') passAll();
            }
            break;
          }
          case 'ryukyoku': {
            for (let k = 0; k < 4; k++) logDeltas[k]! += e.deltas?.[k] ?? 0;
            // nine terminals, whether or not the log names it (libriichi logs give no reason)
            const kyuushu = st().phase === 'playing' && st().hand.sub === 'action' && eng.legalActions(st().hand.turn).some((a) => a.type === 'kyuushu');
            if (e.reason === 'kyushukyuhai' || (kyuushu && !e.reason)) apply({ type: 'kyuushu', seat: st().hand.turn });
            // a triple ron: everyone who could ron did
            else if (
              st().phase === 'playing' && st().hand.sub === 'claim' &&
              (e.reason === 'sanchaho' || e.reason === 'ron3' ||
                // no reason given (libriichi): three seats could ron this tile
                (!e.reason && eng.pendingClaimants().filter((p) => eng.legalActions(p).some((a) => a.type === 'ron')).length >= 3))
            ) {
              for (const s of eng.pendingClaimants()) {
                apply(eng.legalActions(s).some((a) => a.type === 'ron') ? { type: 'ron', seat: s } : { type: 'pass', seat: s });
              }
            }
            else if (st().phase === 'playing' && st().hand.sub === 'claim') passAll();
            break;
          }
          case 'end_kyoku': {
            const r = st().lastResult;
            if (st().phase !== 'hand_end' || !r) notes.push(`the hand did not end in the engine (phase ${st().phase})`);
            // (a log without deltas can't be compared on points; its moves still were)
            else if (hasDeltas && r.deltas.join() !== logDeltas.join()) notes.push(`deltas: engine ${r.deltas.join()} vs log ${logDeltas.join()}`);
            // on to the next hand — unless this was the log's last one
            if (st().phase === 'hand_end' && seg !== segs.at(-1)) apply({ type: 'advance' });
            break;
          }
        }
      } catch (err) {
        notes.push(`${e.type} ${JSON.stringify({ actor: e.actor, pai: e.pai, consumed: e.consumed })}: ${(err as Error).message}`);
        failed = true;
      }
    }
    const hand: HandReplay = { label, ok: notes.length === 0, notes };
    // the log's last hand: does the engine end the match where the log does?
    // (reported, not failed: an East-only log replayed as a hanchan goes on)
    if (seg === segs.at(-1) && !failed && evs.some((e) => e.type === 'end_game') && st().phase === 'hand_end') {
      apply({ type: 'advance' });
      hand.matchEnds = st().phase === 'game_end';
    }
    out.push(hand);
    if (failed) break; // the engine's game has diverged from the log
  }
  return out;
}
