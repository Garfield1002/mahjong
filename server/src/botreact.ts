/**
 * Bots react, like the people at the table. They react only to what everyone
 * can see (a finished hand, a double riichi, a third dora, someone's stamp) —
 * never to their own tiles, which a stamp would give away.
 *
 * They react some of the time, a moment later, at most once a hand (apart from
 * answering a person, which has its own cooldown), so it feels like a player
 * and not a trigger. The stamps then go through the table like anyone's: the
 * same rate limit, and held through a claim window.
 */
import type { HandSummary, GameEvent } from '@mahjong/shared';

export const LOVE = 0;
export const LAUGH = 1;
export const SHOCKED = 2;
export const ANGRY = 3;

/** a hand worth reacting to: mangan and up (hand value, before honba and sticks) */
const BIG = 8000;
/** how often a bot reacts when it has something to react to (a yakuman: nearly always) */
export const CHANCE = 1 / 3;
export const CHANCE_STRONG = 0.8;
/** how often a bot answers a person's stamp, and how long before it answers again */
export const REPLY_CHANCE = 1 / 4;
export const REPLY_COOLDOWN_MS = 10_000;
/** the pause before a bot stamps */
export const DELAY_MIN_MS = 600;
export const DELAY_MAX_MS = 1500;

interface Feeling {
  r: number;
  /** a yakuman: react almost always */
  strong: boolean;
}

/** how a seat feels about a finished hand (public facts only), if anything */
export function handFeeling(seat: number, h: HandSummary): Feeling | null {
  const big = (w: HandSummary['wins'][number]) => w.yakuman > 0 || w.points >= BIG;
  // its own win: a big one is love; a small ron off someone is a laugh
  for (const w of h.wins) {
    if (w.seat !== seat) continue;
    if (big(w)) return { r: LOVE, strong: w.yakuman > 0 };
    return w.tsumo ? null : { r: LAUGH, strong: false };
  }
  // dealt into a big hand
  for (const w of h.wins) if (!w.tsumo && w.from === seat && big(w)) return { r: SHOCKED, strong: w.yakuman > 0 };
  // paid for someone's big tsumo: a yakuman is a shock, the rest annoying
  for (const w of h.wins) if (w.tsumo && big(w)) return w.yakuman > 0 ? { r: SHOCKED, strong: true } : { r: ANGRY, strong: false };
  return null;
}

/** how a seat feels about something during play (public events only) */
export function playFeeling(seat: number, ev: GameEvent, ctx: { doubleRiichi: boolean[]; doraCount: number }): Feeling | null {
  if (ev.type === 'riichi' && ev.seat !== seat && ctx.doubleRiichi[ev.seat]) return { r: SHOCKED, strong: false };
  if (ev.type === 'dora' && ctx.doraCount === 3) return { r: SHOCKED, strong: false };
  return null;
}

/** what a bot stamps back at a person's stamp: love for love, otherwise a laugh */
export const replyTo = (r: number): number => (r === LOVE ? LOVE : LAUGH);

export interface BotStamp {
  seat: number;
  r: number;
  delay: number;
}

/** per-table memory: the hand each bot last reacted in, and when it last answered someone */
export interface BotReactMemory {
  hand: (string | null)[];
  replyAt: number[];
}
export const newMemory = (): BotReactMemory => ({ hand: [null, null, null, null], replyAt: [0, 0, 0, 0] });

const delay = (rnd: () => number) => Math.round(DELAY_MIN_MS + rnd() * (DELAY_MAX_MS - DELAY_MIN_MS));

/**
 * The stamps bots send for what just happened.
 * - `bots`: seats played by real bots (not by a bot standing in for someone away:
 *   its stamp would read as that person's)
 * - `handKey`: identifies the hand the events belong to (one react per bot per hand)
 */
export function botStamps(
  bots: number[],
  mem: BotReactMemory,
  what:
    | { kind: 'hand'; hand: HandSummary; handKey: string }
    | { kind: 'play'; events: GameEvent[]; handKey: string; doubleRiichi: boolean[]; doraCount: number }
    | { kind: 'reply'; from: number; r: number; now: number },
  rnd: () => number = Math.random,
): BotStamp[] {
  const out: BotStamp[] = [];
  for (const seat of bots) {
    if (what.kind === 'reply') {
      if (seat === what.from || what.now - mem.replyAt[seat]! < REPLY_COOLDOWN_MS) continue;
      if (rnd() >= REPLY_CHANCE) continue;
      mem.replyAt[seat] = what.now;
      out.push({ seat, r: replyTo(what.r), delay: delay(rnd) });
      continue;
    }
    if (mem.hand[seat] === what.handKey) continue; // already reacted this hand
    let f: Feeling | null = null;
    if (what.kind === 'hand') f = handFeeling(seat, what.hand);
    else for (const ev of what.events) f ??= playFeeling(seat, ev, what);
    if (!f || rnd() >= (f.strong ? CHANCE_STRONG : CHANCE)) continue;
    mem.hand[seat] = what.handKey;
    out.push({ seat, r: f.r, delay: delay(rnd) });
  }
  return out;
}
