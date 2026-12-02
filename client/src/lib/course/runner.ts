/**
 * The course's lessons: short hands on fixed deals, played on the real table
 * with the real engine, entirely in the browser.
 *
 * A lesson is a list of beats: cards to read, quizzes, and moments at the
 * table. At the table you are seat 0 (East, the dealer). The other three are
 * puppets: they discard the tile they draw, never call and never win, unless
 * the lesson says one declares riichi. So the wall alone decides what they
 * throw, and every lesson plays out the same way every time.
 *
 * Each of your decisions at the table is a `play` beat: the coach says what
 * to do, a wrong move is not played (the coach explains instead), and `ideal`
 * is the move the lesson expects (used by the tests, and by "show me").
 */
import { GameEngine, Wall, type Action, type GameEvent, type PlayerView, type RuleConfig } from '@mahjong/engine';

export type Beat =
  /** read: a title, paragraphs, and optional rows of tiles ('123m', '5z', '1m 1p 1s') */
  | { kind: 'card'; title: string; body: string[]; tiles?: string[] }
  /** a question with a few answers (text, or tiles written as above when `tiles`) */
  | { kind: 'quiz'; q: string; options: string[]; tiles?: boolean; answer: number; why: string; tilesShown?: string[] }
  /** at the table: your decision */
  | {
      kind: 'play';
      say: string;
      /** true to accept; otherwise what the coach says (the move isn't played) */
      expect: (a: Action, v: PlayerView) => true | string;
      ideal: (v: PlayerView) => Action;
      /** a tile kind to light up on the table and in your hand (or one picked from the hand) */
      spot?: Spot;
      /** said once the right move is made, while the table plays on */
      after?: string;
    }
  /** at the table: stop when something happens, explain, then go on */
  | { kind: 'watch'; say: string; when: (v: PlayerView, events: GameEvent[]) => boolean; spot?: Spot }
  /**
   * at the table (the app tour): do something with the app itself — light a
   * tile, queue a discard, group tiles, react, flip a chip. The table waits
   * until `done` says so (a string: the coach's correction).
   */
  | { kind: 'try'; say: string; spot?: Spot; done: (ui: Ui, v: PlayerView) => boolean | string };

/** what the app tour can see of the app (not the game): read from its stores */
export interface Ui {
  /** the lit tile kind */
  lit: number | null;
  groups: { tiles: number[]; armed: boolean }[];
  /** queued discards (premoves), tile ids */
  queued: number[];
  auto: { win: boolean; passCalls: boolean; tsumogiri: boolean };
  /** reacts you've sent */
  reacts: number;
  /** a group is open for editing */
  editing: boolean;
  /** times a grouped tile refused to be thrown */
  refused: number;
  /** a draw just cancelled a queued discard */
  canceled: boolean;
  /** the hand has your own order (dragged), not the sorted one */
  ordered: boolean;
  /** sound on */
  sound: boolean;
}

/** a tile kind to light, or a function of the table that picks one */
export type Spot = number | ((v: PlayerView) => number | undefined);
export const spotOf = (s: Spot | undefined, v: PlayerView): number | null => (s == null ? null : typeof s === 'number' ? s : s(v) ?? null);

export interface Deal {
  /** your 13 tiles, and the others' (filled with unrelated tiles when left out) */
  hands: [string, string?, string?, string?];
  /** the live wall from the first draw (yours: you're the dealer), in order */
  draws: string;
  /** dora indicators (first = the one shown), ura dora indicators */
  dora?: string;
  ura?: string;
  /** a puppet declares riichi on its nth discard (1-based) */
  riichi?: { seat: number; on: number };
}

export interface Lesson {
  id: string;
  title: string;
  /** one line for the course menu */
  blurb: string;
  beats: Beat[];
  deal?: Deal;
  /** the app tour: premoves, groups' calls and the auto chips play for you */
  app?: boolean;
}

export const NAMES = ['You', 'Mika', 'Ken', 'Aya'];
/** the course's rules: no red fives (simpler to read), a single hand */
export const COURSE_RULES: Partial<RuleConfig> = { aka: 0, length: 'tonpuusen' };

// ---- tile notation: '123m 55p 7z' (z: 1-4 winds E S W N, 5-7 dragons white green red) ----
const SUIT: Record<string, number> = { m: 0, p: 9, s: 18, z: 27 };
export function kinds(s: string): number[] {
  const out: number[] = [];
  let digits: number[] = [];
  for (const ch of s.replace(/\s+/g, '')) {
    if (ch >= '0' && ch <= '9') digits.push(Number(ch));
    else if (ch in SUIT) {
      for (const d of digits) out.push(SUIT[ch]! + d - 1);
      digits = [];
    } else throw new Error(`bad tile notation "${s}"`);
  }
  if (digits.length) throw new Error(`tile notation "${s}" ends without a suit`);
  return out;
}
export const kind = (s: string): number => kinds(s)[0]!;

/** the wall for a deal: the others' hands are filled with tiles the lesson doesn't use */
export function buildWall(d: Deal): Wall {
  const used = new Array(34).fill(0) as number[];
  const take = (ks: number[]) => ks.forEach((k) => used[k]!++);
  const given = [0, 1, 2, 3].map((i) => (d.hands[i] ? kinds(d.hands[i]!) : null));
  given.forEach((h) => h && take(h));
  const draws = kinds(d.draws);
  take(draws);
  const dora = d.dora ? kinds(d.dora) : [];
  const ura = d.ura ? kinds(d.ura) : [];
  take(dora);
  take(ura);
  for (let k = 0; k < 34; k++) if (used[k]! > 4) throw new Error(`more than four of tile ${k} in the lesson`);
  const busy = new Set(used.flatMap((n, k) => (n ? [k] : [])));
  // fill with kinds the lesson never mentions first, so a filler never helps
  // or matters; only then with spare copies of the rest
  const spare: number[] = [];
  for (const pass of [0, 1])
    for (let k = 0; k < 34; k++) {
      if ((pass === 0) === busy.has(k)) continue;
      for (let c = used[k]!; c < 4; c++) spare.push(k);
    }
  const hands = given.map((h) => {
    if (h) {
      if (h.length !== 13) throw new Error(`a hand needs 13 tiles, got ${h.length}`);
      return h;
    }
    return spare.splice(0, 13);
  });
  const t = (k: number) => ({ kind: k, red: false });
  return Wall.fromScript({ hands: hands.map((h) => h.map(t)), draws: draws.map(t), dora, ura }, { akaPerSuit: 0 });
}

/** a beat played at the table (not a card or a quiz) */
export const atTable = (b: Beat): boolean => b.kind === 'play' || b.kind === 'watch' || b.kind === 'try';

/** one lesson being played: the table part */
export class LessonRun {
  readonly eng: GameEngine;
  /** index into the lesson's beats */
  beat = 0;
  /** the last move's events (for `watch` beats, and the table's callouts) */
  private events: GameEvent[] = [];
  get lastEvents(): GameEvent[] {
    return this.events;
  }
  private puppetDiscards = [0, 0, 0, 0];
  /** a watch beat whose moment has come (waiting for "Next") */
  paused = false;

  constructor(readonly lesson: Lesson) {
    if (!lesson.deal) throw new Error(`lesson ${lesson.id} has no deal`);
    const wall = buildWall(lesson.deal);
    this.eng = GameEngine.withWalls(COURSE_RULES, () => wall);
    // the opening cards are shown before the table: start at the first table beat
    this.beat = lesson.beats.findIndex(atTable);
    this.checkWatch();
  }

  get current(): Beat | undefined {
    return this.lesson.beats[this.beat];
  }

  /**
   * The table as you see it. Moves a lesson isn't about are left out (riichi,
   * kan, the nine-terminals draw) unless the lesson asks for that very move,
   * so a beginner meets each button when it is taught.
   */
  view(): PlayerView {
    const v = this.eng.publicView(0, NAMES);
    const b = this.current;
    let want: Action | null = null;
    if (b?.kind === 'play' && v.legal.length) {
      try {
        want = b.ideal(v);
      } catch {
        want = null;
      }
    }
    const riichiOk = want?.type === 'discard' && !!want.riichi;
    v.legal = v.legal
      .filter((a) => !(a.type === 'ankan' || a.type === 'kakan' || a.type === 'kyuushu') || a.type === want?.type)
      .map((a) => (a.type === 'discard' && a.riichi && !riichiOk ? { type: 'discard', seat: a.seat, tileId: a.tileId } : a));
    return v;
  }

  /** is the lesson's table part over (its beats used up, or the hand ended)? */
  get over(): boolean {
    const b = this.current;
    return !b || b.kind === 'card' || b.kind === 'quiz' || this.eng.getState().phase !== 'playing';
  }

  /** whose move it is: yours, a puppet's, or nobody's (paused, or over) */
  next(): 'you' | 'puppet' | 'wait' {
    if (this.paused || this.eng.getState().phase !== 'playing') return 'wait';
    const v = this.view();
    const mine = v.legal.filter((a) => a.type !== 'pass');
    if (this.current?.kind === 'try') return 'wait';
    if (mine.length) return this.current?.kind === 'play' ? 'you' : 'wait';
    return 'puppet';
  }

  /** a puppet makes its move (call when next() is 'puppet') */
  puppetMove(): void {
    const st = this.eng.getState();
    let action: Action | undefined;
    if (st.hand.sub === 'claim') {
      const seat = this.eng.pendingClaimants().find((s) => s !== 0);
      if (seat === undefined) {
        // only you were asked, and you can only pass
        action = { type: 'pass', seat: 0 };
      } else action = { type: 'pass', seat };
    } else {
      const seat = st.hand.turn;
      const legal = this.eng.legalActions(seat);
      const drawn = st.hand.drawn;
      const n = this.puppetDiscards[seat]! + 1;
      const r = this.lesson.deal?.riichi;
      const wantsRiichi = r && r.seat === seat && r.on === n;
      // a legal discard flagged riichi means "riichi allowed", not required
      const discards = legal.filter((a): a is Extract<Action, { type: 'discard' }> => a.type === 'discard');
      const pick =
        (wantsRiichi && discards.find((a) => a.riichi && a.tileId === drawn?.id)) ||
        (wantsRiichi && discards.find((a) => a.riichi)) ||
        discards.find((a) => a.tileId === drawn?.id) ||
        discards[0];
      if (pick) action = { type: 'discard', seat, tileId: pick.tileId, ...(wantsRiichi && pick.riichi ? { riichi: true } : {}) };
      if (action) this.puppetDiscards[seat] = n;
    }
    if (!action) throw new Error(`lesson ${this.lesson.id}: a puppet has no move`);
    this.apply(action);
  }

  /** your move: played if the lesson expects it, else the coach's reason */
  act(a: Action): true | string {
    const b = this.current;
    if (!b || b.kind !== 'play') return 'Wait a moment…';
    const ok = b.expect(a, this.view());
    if (ok !== true) return ok;
    try {
      this.apply(a);
    } catch {
      return 'That move isn’t possible right now.';
    }
    this.beat++;
    this.checkWatch();
    return true;
  }

  /** a move the app made for you (a premove, an armed call, a chip): no lesson check */
  auto(a: Action): void {
    this.apply(a);
  }

  /** the app tour: you did what a `try` beat asked */
  tryDone(): void {
    if (this.current?.kind !== 'try') return;
    this.beat++;
    this.checkWatch();
  }

  /** "Next" on a watch beat whose moment came */
  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.beat++;
    this.checkWatch();
  }

  private apply(a: Action): void {
    this.events = this.eng.apply(a);
    this.checkWatch();
  }

  private checkWatch(): void {
    const b = this.current;
    if (!this.paused && b?.kind === 'watch' && b.when(this.view(), this.events)) this.paused = true;
  }
}

// ---- helpers for writing beats ----

/** the action that discards a tile of this kind (the drawn one if it is that kind) */
export function discardOf(v: PlayerView, k: number, riichi = false): Action {
  const me = v.seats[v.you]!;
  const hand = me.hand ?? [];
  const tile = hand.find((t) => t.kind === k && t.id === me.drawnId) ?? hand.find((t) => t.kind === k);
  if (!tile) throw new Error(`no tile of kind ${k} in hand`);
  return { type: 'discard', seat: v.you, tileId: tile.id, ...(riichi ? { riichi: true } : {}) };
}
export const kindOfTile = (v: PlayerView, id: number): number | undefined => v.seats[v.you]!.hand?.find((t) => t.id === id)?.kind;
export const isDiscardOf = (a: Action, v: PlayerView, ks: number[]): boolean => a.type === 'discard' && ks.includes(kindOfTile(v, a.tileId) ?? -1);
