/**
 * Bots react, like the people at the table — rarely. They react only to what
 * everyone can see (a finished hand, a double riichi, a third dora, someone's
 * stamp), never to their own tiles, which a stamp would give away.
 *
 * Kept occasional on purpose (aim: one or two bot stamps a game):
 * - one bot per moment, picked from those with a reason; a second joins only
 *   now and then, and later, so they never land in unison;
 * - a table-wide gap between bot stamps (two hands and a minute), except a yakuman;
 * - each reason has its own chance: a big win or a deal-in into one sometimes, a
 *   small ron rarely;
 * - answering a person: one bot at most, now and then, once a minute, and only to
 *   a stamp that broke a silence — a stream of stamps gets at most one answer.
 * Stamps then go through the table like anyone's: the same rate limit, and held
 * through a claim window.
 */
import type { HandSummary, GameEvent } from '@mahjong/shared';

export const LOVE = 0;
export const LAUGH = 1;
export const SHOCKED = 2;
export const ANGRY = 3;

/** table-wide: hands and ms between two bot stamps (a yakuman ignores this) */
export const GAP_HANDS = 2;
export const GAP_MS = 60_000;
/** a second bot joining the first, and how much later */
export const SECOND_CHANCE = 0.15;
const SECOND_AFTER_MS: [number, number] = [1500, 3000];
/** answering a person: chance, table-wide cooldown, and the silence their stamp must break */
export const REPLY_CHANCE = 0.2;
export const REPLY_COOLDOWN_MS = 60_000;
export const REPLY_QUIET_MS = 5_000;
/** pauses before a bot stamps (a double riichi waits out the riichi cut-in) */
const DELAY: [number, number] = [600, 1500];
const DELAY_AFTER_CUTIN: [number, number] = [1900, 2600];
const DELAY_REPLY: [number, number] = [900, 2000];

export interface Feeling {
  r: number;
  /** how likely the bot is to show it */
  chance: number;
  /** a yakuman: worth breaking the table-wide gap */
  strong?: boolean;
  delay?: [number, number];
}

type Win = HandSummary['wins'][number];
/** 0 below mangan, 1 mangan, 2 haneman and up, 3 yakuman (kazoe included) */
export function tier(w: Win): number {
  if (w.yakuman > 0 || /yakuman/i.test(w.limit)) return 3;
  if (w.limit === 'Mangan') return 1;
  return w.limit ? 2 : 0;
}

/** how a seat feels about a finished hand (public facts only), if anything */
export function handFeeling(seat: number, h: HandSummary): Feeling | null {
  for (const w of h.wins) {
    if (w.seat !== seat) continue;
    const t = tier(w);
    if (t === 3) return { r: LOVE, chance: 0.8, strong: true };
    if (t >= 1) return { r: LOVE, chance: 0.35 };
    // a small ron off someone: a smile, rarely (more is gloating)
    return w.tsumo ? null : { r: LAUGH, chance: 0.07 };
  }
  for (const w of h.wins) {
    if (w.tsumo || w.from !== seat) continue;
    const t = tier(w);
    if (t === 3) return { r: SHOCKED, chance: 0.8, strong: true };
    if (t >= 1) return { r: SHOCKED, chance: 0.35 };
  }
  for (const w of h.wins) {
    if (!w.tsumo || w.seat === seat) continue;
    const t = tier(w);
    if (t === 3) return { r: SHOCKED, chance: 0.8, strong: true };
    if (t === 2) return { r: ANGRY, chance: 0.2 };
  }
  return null;
}

/** how a seat feels about something during play (public events only) */
export function playFeeling(seat: number, ev: GameEvent, ctx: { doubleRiichi: boolean[]; doraCount: number }): Feeling | null {
  if (ev.type === 'riichi' && ev.seat !== seat && ctx.doubleRiichi[ev.seat]) return { r: SHOCKED, chance: 0.3, delay: DELAY_AFTER_CUTIN };
  if (ev.type === 'dora' && ctx.doraCount === 3) return { r: SHOCKED, chance: 0.3 };
  return null;
}

/** the face a bot answers a person's with; none for anger (laughing back reads as taunting) */
export const replyTo = (r: number): number | null => (r === ANGRY ? null : r);

export interface BotStamp {
  seat: number;
  r: number;
  delay: number;
}

/** per-table memory */
export interface BotReactMemory {
  /** per seat: the hand it last reacted in (once a hand) */
  hand: (string | null)[];
  /** the table's last bot stamp (not counting answers): hands played then, and when */
  last: { hands: number; at: number } | null;
  /** when a bot last answered someone, and when a person last stamped */
  replyAt: number;
  personAt: number;
}
export const newMemory = (): BotReactMemory => ({ hand: [null, null, null, null], last: null, replyAt: -Infinity, personAt: -Infinity });

const within = ([lo, hi]: [number, number], rnd: () => number) => Math.round(lo + rnd() * (hi - lo));

/**
 * The stamps bots send for what just happened.
 * - `bots`: seats played by real bots (never one standing in for someone away:
 *   its stamp would read as that person's)
 * - `handKey`: the hand the events belong to; `hands`: hands played at the table
 */
export function botStamps(
  bots: number[],
  mem: BotReactMemory,
  what:
    | { kind: 'hand'; hand: HandSummary; handKey: string; hands: number; now: number }
    | { kind: 'play'; events: GameEvent[]; handKey: string; hands: number; now: number; doubleRiichi: boolean[]; doraCount: number }
    | { kind: 'reply'; from: number; r: number; now: number },
  rnd: () => number = Math.random,
): BotStamp[] {
  if (what.kind === 'reply') {
    const quiet = what.now - mem.personAt >= REPLY_QUIET_MS;
    mem.personAt = what.now;
    const r = replyTo(what.r);
    const others = bots.filter((s) => s !== what.from);
    if (!quiet || r === null || !others.length || what.now - mem.replyAt < REPLY_COOLDOWN_MS) return [];
    if (rnd() >= REPLY_CHANCE) return [];
    mem.replyAt = what.now;
    return [{ seat: others[Math.floor(rnd() * others.length)]!, r, delay: within(DELAY_REPLY, rnd) }];
  }

  // who has a reason (and hasn't reacted this hand)
  const feel: { seat: number; f: Feeling }[] = [];
  for (const seat of bots) {
    if (mem.hand[seat] === what.handKey) continue;
    let f: Feeling | null = null;
    if (what.kind === 'hand') f = handFeeling(seat, what.hand);
    else for (const ev of what.events) f ??= playFeeling(seat, ev, what);
    if (f) feel.push({ seat, f });
  }
  if (!feel.length) return [];
  // a yakuman first; otherwise anyone with a reason, at random
  const strong = feel.filter((x) => x.f.strong);
  const pool = strong.length ? strong : feel;
  const first = pool[Math.floor(rnd() * pool.length)]!;
  const gapOk = !mem.last || (what.hands - mem.last.hands >= GAP_HANDS && what.now - mem.last.at >= GAP_MS);
  if (!gapOk && !first.f.strong) return [];
  if (rnd() >= first.f.chance) return [];

  const out: BotStamp[] = [{ seat: first.seat, r: first.f.r, delay: within(first.f.delay ?? DELAY, rnd) }];
  const rest = feel.filter((x) => x !== first);
  if (rest.length && rnd() < SECOND_CHANCE) {
    const second = rest[Math.floor(rnd() * rest.length)]!;
    out.push({ seat: second.seat, r: second.f.r, delay: out[0]!.delay + within(SECOND_AFTER_MS, rnd) });
  }
  for (const s of out) mem.hand[s.seat] = what.handKey;
  mem.last = { hands: what.hands, at: what.now };
  return out;
}
