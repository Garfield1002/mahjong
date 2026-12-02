/**
 * The coach's reasons, in plain words: why the hint throws this tile, and why
 * not the one you picked. Built on the bot's own rating of each discard
 * (rateDiscards), so the words always match the move it suggests.
 */
import { chooseBotAction, countsOf, isHonor, isSimple, isYaochuu, rateDiscards, type DiscardRating, type PlayerView, type RatedDiscard } from '@mahjong/engine';

/** seats by name, as the table shows them: "Ken", "Ken and Aya" */
const list1 = (v: PlayerView, seats: number[]) => seats.map((s) => v.seats[s]?.name ?? '').join(' and ');

const SUITS = ['characters', 'circles', 'bamboo'];
const HONORS = ['East wind', 'South wind', 'West wind', 'North wind', 'white dragon', 'green dragon', 'red dragon'];

/** "4 of circles", "West wind" */
export function tileName(k: number): string {
  return k >= 27 ? HONORS[k - 27]! : `${(k % 9) + 1} of ${SUITS[Math.floor(k / 9)]}`;
}
/** "4s of circles", "West winds" */
export function tilesName(k: number): string {
  return k >= 27 ? `${HONORS[k - 27]!}s` : `${(k % 9) + 1}s of ${SUITS[Math.floor(k / 9)]}`;
}
const the = (k: number) => `the ${tileName(k)}`;
const rank = (k: number) => (k % 9) + 1;
const suit = (k: number) => SUITS[Math.floor(k / 9)]!;
const sameSuit = (a: number, b: number) => a < 27 && b >= 0 && b < 27 && Math.floor(a / 9) === Math.floor(b / 9);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function list(ks: number[]): string {
  const names = ks.map(tileName);
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`;
}

/** what the tile is doing in the hand, if anything: "part of your run 3-4-5 of circles" */
export function roleOf(counts: number[], k: number): string | null {
  if (counts[k]! >= 3) return `part of your three ${tilesName(k)}`;
  if (k < 27) {
    for (const lo of [k - 2, k - 1, k]) {
      if (lo < 0 || !sameSuit(k, lo) || !sameSuit(k, lo + 2)) continue;
      if (counts[lo]! && counts[lo + 1]! && counts[lo + 2]!) return `part of your run ${rank(lo)}-${rank(lo) + 1}-${rank(lo) + 2} of ${suit(k)}`;
    }
  }
  if (counts[k] === 2) return `one of your pair of ${tilesName(k)}`;
  if (k < 27) {
    for (const d of [1, -1]) {
      const n = k + d;
      if (!sameSuit(k, n) || !counts[n]) continue;
      const lo = Math.min(k, n);
      const outs = [lo - 1, lo + 2].filter((x) => sameSuit(k, x)).map(rank);
      return `part of your ${rank(lo)}-${rank(lo) + 1} of ${suit(k)}, which waits on a ${outs.join(' or ')}`;
    }
    for (const d of [2, -2]) {
      const n = k + d;
      if (!sameSuit(k, n) || !counts[n]) continue;
      const lo = Math.min(k, n);
      return `part of your ${rank(lo)}-${rank(lo) + 2} of ${suit(k)}, which waits on a ${rank(lo) + 1}`;
    }
  }
  return null;
}

/** why a lonely tile is the one to let go */
function lonelyWhy(r: DiscardRating, counts: number[], k: number): string {
  if (r.unseen[k] === 0 && counts[k]! < 2) return `${cap(the(k))} is lonely, and every other copy is already out: it can never pair up.`;
  if (isHonor(k)) {
    return r.valueHonors.includes(k)
      ? `${cap(the(k))} is lonely: three of them would be a yaku, but you'd need both of the other copies.`
      : `${cap(the(k))} is a lonely honor worth nothing to you: honors never make runs, only pairs and triplets.`;
  }
  if (!isSimple(k)) return `${cap(the(k))} is a lonely end tile: a ${rank(k)} can join a run only one way.`;
  return `${cap(the(k))} has no neighbours in your hand to make a run with.`;
}

/** why a tile is safe (or the safest) against the threats */
function safeWhy(v: PlayerView, r: DiscardRating, k: number): string {
  const t = r.threats.filter((x) => x.weight >= 1).map((x) => x.seat);
  const seats = t.length ? t : r.threats.map((x) => x.seat);
  const theirs = (s: number) => new Set(v.seats[s]!.discards.map((d) => d.kind));
  if (seats.length && seats.every((s) => theirs(s).has(k))) {
    return `${list1(v, seats)} already threw ${the(k)}, so ${seats.length > 1 ? 'they' : v.seats[seats[0]!]?.name} can't win on it.`;
  }
  if (r.unseen[k] === 0) return `Every other ${tileName(k)} is in sight, so nobody can be waiting on it.`;
  if (isHonor(k) && r.unseen[k]! <= 1) return `Only one ${tileName(k)} is hidden: nobody is likely to be waiting on it.`;
  if (k < 27 && seats.length) {
    const sujis = [k - 3, k + 3].filter((x) => sameSuit(k, x) && seats.every((s) => theirs(s).has(x)));
    if (sujis.length) return `${list1(v, seats)} threw the ${rank(sujis[0]!)}, so a two-sided wait can't be on this ${rank(k)}.`;
  }
  return `${cap(the(k))} is the least risky tile you hold.`;
}


/** why a tile is risky */
function riskWhy(v: PlayerView, r: DiscardRating, k: number): string {
  const seats = r.threats.filter((x) => x.weight >= 1).map((x) => x.seat);
  const who = list1(v, seats.length ? seats : r.threats.map((x) => x.seat));
  if (isHonor(k)) return `${r.unseen[k]} more ${tilesName(k)} are hidden, so ${who} could be waiting on one.`;
  if (!isSimple(k)) return `${who} hasn't thrown it, and it could finish their hand.`;
  return `${who} hasn't thrown it, and a middle tile fits the most waits.`;
}

function waitsText(r: DiscardRating, x: RatedDiscard): string {
  const left = x.waits.reduce((n, w) => n + r.unseen[w]!, 0);
  return `${list(x.waits)} (${left} left)`;
}

function threatIntro(v: PlayerView, r: DiscardRating): string {
  const riichi = r.threats.filter((t) => v.seats[t.seat]!.riichi || v.seats[t.seat]!.discards.some((d) => d.riichi)).map((t) => t.seat);
  const what = riichi.length ? `${list1(v, riichi)} declared riichi` : `${list1(v, r.threats.map((t) => t.seat))} looks close to winning`;
  const near = Math.min(...r.rated.map((y) => y.shanten));
  return `${what}, and your hand is ${near <= 1 ? 'not ready yet' : 'far from ready'}: too far behind to race. Play safe. `;
}

/** why the hint throws `x` */
function whyPick(v: PlayerView, r: DiscardRating, x: RatedDiscard, riichi: boolean): string {
  const me = v.seats.find((s) => s.seat === v.you)!;
  const counts = countsOf(me.hand!.map((t) => t.kind));
  const k = x.kind;
  if (r.fold) return threatIntro(v, r) + safeWhy(v, r, k);
  if (x.shanten === 0) {
    const s = `Throwing ${the(k)} makes you tenpai, waiting on ${waitsText(r, x)}.`;
    return riichi ? `${s} Declare riichi as you throw it: it gives your closed hand a yaku.` : s;
  }
  const role = roleOf(counts, k);
  const peers = r.rated.filter((y) => y.shanten === x.shanten);
  const most = peers.every((y) => y.ukeire <= x.ukeire) && peers.length > 1;
  const after = most ? 'Without it, the most draws still help your hand.' : '';
  const why = role ? `${cap(the(k))} is the weakest piece: it's ${role}, but you lose the least without it.` : lonelyWhy(r, counts, k);
  const danger = r.threats.length && x.danger === Math.min(...peers.map((y) => y.danger)) && peers.length > 1 ? ' It is also the safest of your good options.' : '';
  return `${why} ${after}${danger}`.replace(/\s+/g, ' ').trim();
}

/** why not throw `y` (the tile you picked) rather than `x` (the hint) */
function whyNot(v: PlayerView, r: DiscardRating, x: RatedDiscard, y: RatedDiscard): string {
  const me = v.seats.find((s) => s.seat === v.you)!;
  const counts = countsOf(me.hand!.map((t) => t.kind));
  const k = y.kind;
  const pick = `Throw ${the(x.kind)} instead.`;
  if (r.fold && y.danger > x.danger) return `${cap(the(k))} is risky: ${riskWhy(v, r, k)} ${safeWhy(v, r, x.kind).replace(/\.$/, '')} — throw that instead.`;
  if (y.shanten > x.shanten) {
    const role = roleOf(counts, k);
    const back = x.shanten === 0 ? 'you would no longer be tenpai' : 'your hand gets slower';
    return `${cap(the(k))} is ${role ?? 'doing work in your hand'}: throwing it sets you back — ${back}. ${pick}`;
  }
  if (y.furiten && !x.furiten) return `Throwing ${the(k)} leaves you waiting on a tile you already threw: furiten, so you could only win by drawing it yourself. ${pick}`;
  if (x.shanten === 0 && y.waits.length && Math.round(y.ukeire) < Math.round(x.ukeire)) {
    return `Both make you tenpai, but ${the(k)} leaves you waiting on ${waitsText(r, y)}; ${the(x.kind)} on ${waitsText(r, x)}. ${pick}`;
  }
  if (Math.round(y.ukeire) < Math.round(x.ukeire)) {
    const role = roleOf(counts, k);
    return `After ${the(k)}, fewer draws help your hand than after ${the(x.kind)}.${role ? ` The ${tileName(k)} is ${role}.` : ''} ${pick}`;
  }
  if (r.threats.length && y.danger > x.danger) return `They're about as useful, but ${the(k)} is riskier: ${riskWhy(v, r, k)} ${pick}`;
  if (r.dora.includes(k)) return `${cap(the(k))} is a dora: each one in your winning hand is worth an extra han. Keep it. ${pick}`;
  if (me.hand!.some((t) => t.kind === k && t.red)) return `That's a red five: it's worth an extra han if you win. Keep it. ${pick}`;
  if (r.valueHonors.includes(k) && counts[k]! >= 2) return `Your pair of ${tilesName(k)} can become a yaku: one more makes a triplet worth a han. ${pick}`;
  return `It's close — ${the(k)} would do almost as well. ${cap(the(x.kind))} is just a little less useful to you.`;
}

/**
 * The coach's word on a discard: why the hint throws what it does, or with
 * `chosen` (a kind you have picked out), why not that one. Null when it isn't
 * your turn to discard.
 */
export function explainDiscard(v: PlayerView, riichi: boolean, chosen?: number | null, pick?: number | null): { kind: number; text: string } | null {
  const r = rateDiscards(v);
  if (!r) return null;
  // `pick`: the coach's own choice (a plan can prefer a near-equal tile to the bot's)
  const x = (pick != null && r.rated.find((z) => z.kind === pick)) || r.rated[0]!;
  const y = chosen == null ? undefined : r.rated.find((z) => z.kind === chosen);
  const text = y && y.kind !== x.kind ? whyNot(v, r, x, y) : whyPick(v, r, x, riichi);
  return { kind: x.kind, text };
}

// ---------------------------------------------------------------- the Hint

const valueHonor = (v: PlayerView, k: number) => k >= 31 || k === 27 + ((v.you - v.dealer + 4) % 4) || k === v.roundWind;

/** the yaku an open hand of yours already has: a triplet (or kan) of a value honor */
function valueMeld(v: PlayerView): number | null {
  const me = v.seats.find((s) => s.seat === v.you)!;
  const m = me.melds.find((m) => m.type !== 'chi' && valueHonor(v, m.tiles[0]!));
  return m ? m.tiles[0]! : null;
}

/** why the bot calls this tile — naming the yaku the open hand will have */
function callWhy(v: PlayerView, type: 'pon' | 'chi' | 'daiminkan'): string {
  const k = v.claim?.tile.kind ?? -1;
  const press = type === 'daiminkan' ? 'Kan' : type === 'pon' ? 'Pon' : 'Chi';
  if (type !== 'chi' && valueHonor(v, k)) return `Call it — press ${press}. Three ${tilesName(k)} are a yaku on their own, so your hand can win even once it's open.`;
  const have = valueMeld(v);
  if (have != null) return `Call it — press ${press}. Your three ${tilesName(have)} already give the hand a yaku, so calling costs nothing and brings you closer to tenpai.`;
  return `Call it — press ${press}. Your hand is all middle tiles, so it keeps a yaku (tanyao) once open, and this call brings you closer to tenpai.`;
}

/** why the bot lets this tile go */
function passWhy(v: PlayerView): string {
  const me = v.seats.find((s) => s.seat === v.you)!;
  const k = v.claim?.tile.kind;
  if (me.riichi) return 'You’re in riichi: your hand is locked, so you can only win. Press Pass.';
  const calls = v.legal.some((a) => a.type === 'pon' || a.type === 'chi');
  const riichi = v.seats.filter((s) => s.seat !== v.you && s.riichi);
  if (riichi.length && calls) {
    return `${riichi.map((s) => s.name).join(' and ')} declared riichi: calling now uses up tiles you'd want for defence, and your hand isn't close enough to race. Press Pass.`;
  }
  if (calls) {
    const closed = me.melds.every((m) => m.type === 'ankan');
    const junk = (me.hand ?? []).some((t) => !isSimple(t.kind)) || (k != null && !isSimple(k));
    if (junk && valueMeld(v) == null && !(k != null && valueHonor(v, k))) {
      return `Calling opens your hand, and an open hand needs a yaku: this one would have none (it isn't all middle tiles, and the tile isn't a value honor). Press Pass${closed ? ' and keep riichi in reach' : ''}.`;
    }
    return `This call wouldn't bring you closer to tenpai — ${closed ? 'staying closed keeps riichi in reach' : 'keep your options open'}. Press Pass.`;
  }
  return 'Let it go: press Pass.';
}

/**
 * What the bot would do in your place, and why (the practice game's Hint, and
 * a coached table's). With `chosen` (a tile kind you picked out) on your
 * discard, why not that one.
 */
export function hintFor(v: PlayerView, chosen?: number | null): { kind?: number; text: string } | null {
  if (v.phase !== 'playing' || !v.legal.length) return null;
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
    case 'kyuushu': {
      const me = v.seats.find((s) => s.seat === v.you)!;
      const n = new Set((me.hand ?? []).filter((t) => isYaochuu(t.kind)).map((t) => t.kind)).size;
      return { text: `Your first hand holds ${n} different end tiles and honors — too scattered to build. You may call the hand off: press Abort (九種九牌). It's an abortive draw: nobody pays, and the hand is dealt again.` };
    }
    default:
      return null;
  }
}
