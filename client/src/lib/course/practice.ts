/**
 * The practice game: a short game (East round only) against three bots, in
 * the browser, with a coach. The coach speaks up at the moments a beginner
 * needs — once each, so it never nags — and a Hint button asks the bot what it
 * would do in your place.
 */
import { GameEngine, chooseBotAction, type Action, type GameEvent, type PlayerView } from '@mahjong/engine';
import { waitsOf } from '../waits';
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

  /** what the bot would do in your place */
  hint(): { kind?: number; text: string } | null {
    const v = this.view();
    if (!v.legal.length) return null;
    const a = chooseBotAction(v);
    if (!a) return null;
    switch (a.type) {
      case 'discard': {
        const k = v.seats[0]!.hand?.find((t) => t.id === a.tileId)?.kind;
        return { kind: k, text: a.riichi ? 'Declare riichi, and discard the lit tile.' : 'Discard the lit tile.' };
      }
      case 'tsumo':
        return { text: 'Win: press Tsumo.' };
      case 'ron':
        return { text: 'Win: press Ron.' };
      case 'pon':
      case 'chi':
      case 'daiminkan':
        return { text: `Call it: press ${a.type === 'daiminkan' ? 'Kan' : a.type === 'pon' ? 'Pon' : 'Chi'}.` };
      case 'pass':
        return { text: 'Let it go: press Pass.' };
      case 'ankan':
      case 'kakan':
        return { text: 'Make the kan.' };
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
