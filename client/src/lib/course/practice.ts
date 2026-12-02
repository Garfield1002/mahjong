/**
 * The practice game: a short game (East round only) against three bots, in
 * the browser, with a coach. The coach speaks up at the moments a beginner
 * needs — once each, so it never nags — and a Hint button asks the bot what it
 * would do in your place.
 */
import { GameEngine, chooseBotAction, isSimple, type Action, type GameEvent, type PlayerView } from '@mahjong/engine';
import { waitsOf } from '../waits';
import { explainDiscard, tileName } from './explain';
import { NAMES } from './runner';

export class Practice {
  readonly eng: GameEngine;
  /** tips already given this game (most are said once) */
  private said = new Set<string>();
  private riichiSeen = [false, false, false, false];

  constructor(seed = `practice-${Date.now()}`) {
    this.eng = GameEngine.newGame(seed, { length: 'tonpuusen' });
  }

  view(): PlayerView {
    return this.eng.publicView(0, NAMES);
  }

  /** whose move: yours, a bot's, or nobody's (a hand or the game ended) */
  next(): 'you' | 'bot' | 'hand_end' | 'game_end' {
    const st = this.eng.getState();
    if (st.phase === 'game_end') return 'game_end';
    if (st.phase === 'hand_end') return 'hand_end';
    const mine = this.eng.legalActions(0);
    if (st.hand.sub === 'claim') {
      const pending = this.eng.pendingClaimants();
      if (pending.includes(0) && mine.length) return 'you';
      return 'bot';
    }
    return st.hand.turn === 0 ? 'you' : 'bot';
  }

  botMove(): GameEvent[] {
    const st = this.eng.getState();
    const seat = st.hand.sub === 'claim' ? this.eng.pendingClaimants().find((s) => s !== 0)! : st.hand.turn;
    const a = chooseBotAction(this.eng.publicView(seat, NAMES)) ?? this.eng.legalActions(seat)[0]!;
    return this.eng.apply(a);
  }

  act(a: Action): GameEvent[] {
    return this.eng.apply(a);
  }

  advance(): void {
    if (this.eng.getState().phase === 'hand_end') this.eng.apply({ type: 'advance' });
  }

  /**
   * What the bot would do in your place, and why. With `chosen` (a tile kind
   * you picked out) on your discard, why not that one.
   */
  hint(chosen?: number | null): { kind?: number; text: string } | null {
    const v = this.view();
    if (!v.legal.length) return null;
    const a = chooseBotAction(v);
    if (!a) return null;
    switch (a.type) {
      case 'discard':
        return explainDiscard(v, !!a.riichi, chosen) ?? { text: 'Discard the lit tile.' };
      case 'tsumo':
        return { text: 'Your hand is complete: press Tsumo to win.' };
      case 'ron':
        return { text: 'That tile completes your hand: press Ron to win.' };
      case 'pon':
      case 'chi':
      case 'daiminkan':
        return { text: callWhy(v, a.type) };
      case 'pass':
        return { text: passWhy(v) };
      case 'ankan':
      case 'kakan':
        return { text: 'Make the kan: your hand loses nothing, and a new dora indicator turns over.' };
      default:
        return null;
    }
  }

  /**
   * The coach’s word for this moment, if any (called after each change);
   * most tips are given once a game.
   */
  tip(): string | null {
    const v = this.view();
    const once = (key: string, text: string) => (this.said.has(key) ? null : (this.said.add(key), text));
    if (v.phase !== 'playing') return null;

    // someone else declared riichi (each time)
    for (let s = 1; s < 4; s++) {
      if (v.seats[s]!.riichi && !this.riichiSeen[s]) {
        this.riichiSeen[s] = true;
        return `${NAMES[s]} declared riichi. Tiles in ${NAMES[s]}’s discards are safe to throw.`;
      }
    }
    const legal = v.legal;
    if (legal.some((a) => a.type === 'tsumo' || a.type === 'ron')) {
      return once('win', `You can win: press ${legal.some((a) => a.type === 'ron') ? 'Ron' : 'Tsumo'}!`);
    }
    if (v.blockedWin) {
      return v.blockedWin.reason === 'furiten'
        ? once('furiten-block', 'That tile completes your hand, but you’re furiten: one of your waits is in your own discards. Only a tsumo can win now.')
        : once('noyaku-block', 'That tile completes your hand, but it has no yaku, so you can’t win on it. Riichi would have given you one.');
    }
    const calls = legal.filter((a) => a.type === 'pon' || a.type === 'chi');
    if (calls.length && v.claim) {
      const k = v.claim.tile.kind;
      const seatWind = 27 + ((v.you - v.dealer + 4) % 4);
      const valuable = k >= 31 || k === seatWind || k === v.roundWind;
      if (valuable && calls.some((a) => a.type === 'pon')) return once('pon-yakuhai', 'A pon of this tile is a yaku on its own (yakuhai): a good call.');
      return once('call', 'You can call this tile. Calling opens your hand: no riichi afterwards, and you still need a yaku — like all middle tiles (tanyao). When unsure, Pass.');
    }
    if (legal.some((a) => a.type === 'discard' && a.riichi) && !v.seats[0]!.riichi && v.seats[0]!.melds.length === 0) {
      return once('riichi', 'You can declare riichi: press Riichi, then discard. It gives a closed hand a yaku.');
    }
    const w = waitsOf(v);
    if (w?.furiten) return once('furiten', 'You’re furiten: one of your waits is in your discards. You can only win by tsumo.');
    if (w) return once('tenpai', 'You’re tenpai! The slip by your hand shows your waits.');
    if (v.turn === 0 && v.sub === 'action') return once('start', 'A short game against three bots. Play as you learned — tap Hint any time for a suggestion.');
    return null;
  }
}

const valueHonor = (v: PlayerView, k: number) => k >= 31 || k === 27 + ((v.you - v.dealer + 4) % 4) || k === v.roundWind;

/** why the bot calls this tile */
function callWhy(v: PlayerView, type: 'pon' | 'chi' | 'daiminkan'): string {
  const k = v.claim?.tile.kind ?? -1;
  const press = type === 'daiminkan' ? 'Kan' : type === 'pon' ? 'Pon' : 'Chi';
  if (type !== 'chi' && valueHonor(v, k)) return `Call it — press ${press}. Three ${tileName(k)}s are a yaku on their own, so your hand can win even once it's open.`;
  return `Call it — press ${press}. Your hand is all middle tiles, so it keeps a yaku (tanyao) once open, and this call brings you closer to tenpai.`;
}

/** why the bot lets this tile go */
function passWhy(v: PlayerView): string {
  const me = v.seats.find((s) => s.seat === v.you)!;
  const k = v.claim?.tile.kind;
  if (me.riichi) return 'You’re in riichi: your hand is locked, so you can only win. Press Pass.';
  const riichi = v.seats.filter((s) => s.seat !== v.you && s.riichi);
  if (riichi.length && v.legal.some((a) => a.type === 'pon' || a.type === 'chi')) {
    return `${riichi.map((s) => s.name).join(' and ')} declared riichi: calling now uses up tiles you'd want for defence, and your hand isn't close enough to race. Press Pass.`;
  }
  if (v.legal.some((a) => a.type === 'pon' || a.type === 'chi')) {
    const closed = me.melds.every((m) => m.type === 'ankan');
    const junk = (me.hand ?? []).some((t) => !isSimple(t.kind)) || (k != null && !isSimple(k));
    if (junk && !(k != null && valueHonor(v, k))) {
      return `Calling opens your hand, and an open hand needs a yaku: this one would have none (it isn't all middle tiles, and the tile isn't a value honor). Press Pass${closed ? ' and keep riichi in reach' : ''}.`;
    }
    return `This call wouldn't bring you closer to tenpai — ${closed ? 'staying closed keeps riichi in reach' : 'keep your options open'}. Press Pass.`;
  }
  return 'Let it go: press Pass.';
}
