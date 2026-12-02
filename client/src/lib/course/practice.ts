/**
 * The practice game: a short game (East round only) against three bots, in
 * the browser, with a coach. The coach speaks up at the moments a beginner
 * needs — once each, so it never nags — beside the coach's panel (the plan,
 * and the move).
 */
import { GameEngine, chooseBotAction, type Action, type GameEvent, type PlayerView } from '@mahjong/engine';
import { waitsOf } from '../waits';
import { NAMES } from './runner';

export class Practice {
  readonly eng: GameEngine;
  /** tips already given this game (most are said once) */
  private said = new Set<string>();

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
   * A rule tip for this moment, if any (called after each change), once a
   * game each: the plan and the move are the coach panel's.
   */
  tip(): string | null {
    const v = this.view();
    const once = (key: string, text: string) => (this.said.has(key) ? null : (this.said.add(key), text));
    if (v.phase !== 'playing') return null;

    const legal = v.legal;
    if (legal.some((a) => a.type === 'tsumo' || a.type === 'ron')) {
      return once('win', `You can win: press ${legal.some((a) => a.type === 'ron') ? 'Ron' : 'Tsumo'}!`);
    }
    if (v.blockedWin) {
      return v.blockedWin.reason === 'furiten'
        ? once('furiten-block', 'That tile completes your hand, but you’re furiten: one of your waits is in your own discards. Only a tsumo can win now.')
        : once('noyaku-block', 'That tile completes your hand, but it has no yaku, so you can’t win on it. Riichi would have given you one.');
    }
    const w = waitsOf(v);
    if (w?.furiten) return once('furiten', 'You’re furiten: one of your waits is in your discards. You can only win by tsumo.');
    if (w) return once('tenpai', 'You’re tenpai! The slip by your hand shows your waits.');
    if (v.turn === 0 && v.sub === 'action') return once('start', 'A short game against three bots. The coach up here shows your plan; + Tactics adds the move.');
    return null;
  }
}

