/**
 * Step through a finished game: the server's record (seed, rules, actions,
 * names) is replayed with the engine, so every frame is the exact table one
 * seat saw at that moment. A frame follows each move that changes the table
 * (passes are folded into the move before them).
 */
import { GameEngine, type Action, type PlayerView, type RuleConfig } from '@mahjong/engine';

export interface GameRecord {
  seed: string;
  rules: Partial<RuleConfig>;
  actions: Action[];
  names: string[];
}

export class Replay {
  /** frame i shows the table after `cuts[i]` actions */
  readonly cuts: number[];
  /** the frame each hand starts on */
  readonly handStarts: number[];
  private eng: GameEngine;
  private applied = 0;

  constructor(readonly rec: GameRecord) {
    const cuts = [0];
    const handStarts = [0];
    rec.actions.forEach((a, i) => {
      if (a.type === 'pass') {
        cuts[cuts.length - 1] = i + 1; // a pass shows nothing new: fold it in
        return;
      }
      if (a.type === 'advance') handStarts.push(cuts.length);
      cuts.push(i + 1);
    });
    this.cuts = cuts;
    this.handStarts = handStarts;
    this.eng = GameEngine.newGame(rec.seed, rec.rules);
  }

  get frames(): number {
    return this.cuts.length;
  }

  /** the hand a frame belongs to (0-based) */
  handOf(frame: number): number {
    let h = 0;
    while (h + 1 < this.handStarts.length && this.handStarts[h + 1]! <= frame) h++;
    return h;
  }

  /** the table at `frame` as `seat` saw it, with nothing left to decide */
  view(frame: number, seat: number): PlayerView {
    const want = this.cuts[Math.max(0, Math.min(frame, this.cuts.length - 1))]!;
    if (want < this.applied) {
      // going back: rebuild (the record was checked when it was played)
      this.eng = GameEngine.replay(this.rec.seed, this.rec.rules, this.rec.actions.slice(0, want), { lenient: true });
      this.applied = want;
    }
    while (this.applied < want) this.eng.apply(this.rec.actions[this.applied++]!);
    const v = this.eng.publicView(seat, this.rec.names);
    const { claim: _claim, blockedWin: _blocked, ...rest } = v;
    return { ...rest, legal: [] };
  }
}
