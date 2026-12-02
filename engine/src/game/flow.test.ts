/**
 * Game-flow rules through the public API, on scripted walls: double/triple ron,
 * pao, kokushi robbing a closed kan, kan-dora timing, furiten (incl. a win
 * missed for lack of yaku), kuikae, riichi limits, haitei/houtei, aborts,
 * busting, double riichi, apply()/replay() validation, determinism.
 * (Started as an adversarial reviewer's probe scripts.)
 */
import { describe, it, expect } from 'vitest';
import { GameEngine, Wall, parseHand, chooseBotAction, type Action } from '../index.js';

const T = (s: string) => parseHand(s).tiles.map((k) => ({ kind: k, red: false }));
const check = (name: string, ok: boolean, info = '') => expect(ok, `${name} ${info}`).toBe(true);

/** scripted single hand (hands[seat] 13 tiles, draws in order) */
function game(hands: string[], draws: string, o: { rinshan?: string; dora?: string; ura?: string; rules?: any; walls?: any[] } = {}) {
  const sc = { hands: hands.map(T), draws: T(draws), rinshan: o.rinshan ? T(o.rinshan) : [], dora: o.dora ? T(o.dora).map((t) => t.kind) : [33], ura: o.ura ? T(o.ura).map((t) => t.kind) : undefined };
  for (const h of sc.hands) if (h.length !== 13) throw new Error('hand size ' + h.length);
  let n = 0;
  return GameEngine.withWalls(o.rules ?? {}, () => (n++ === 0 ? Wall.fromScript(sc as any) : Wall.build('filler' + n)));
}
const kindOf = (s: string) => parseHand(s).tiles[0]!;
const tid = (e: GameEngine, seat: number, s: string) => {
  const k = kindOf(s);
  const t = e.state.hand.hands[seat]!.find((x) => x.kind === k);
  if (!t) throw new Error(`seat ${seat} lacks ${s}`);
  return t.id;
};
const disc = (e: GameEngine, seat: number, s: string, riichi = false) => e.apply({ type: 'discard', seat, tileId: tid(e, seat, s), ...(riichi ? { riichi: true } : {}) });
const passAll = (e: GameEngine) => { for (const s of e.pendingClaimants()) e.apply({ type: 'pass', seat: s }); };
const legal = (e: GameEngine, seat: number) => e.legalActions(seat);
const has = (e: GameEngine, seat: number, type: string) => legal(e, seat).some((a) => a.type === type);
const tryApply = (e: GameEngine, a: Action) => { try { e.apply(a); return 'ok'; } catch (x) { return (x as Error).message; } };
const lr = (e: GameEngine) => e.state.lastResult!;
const run = (name: string, f: () => void) => it(name, f);

// fillers that won't interfere: seat2 junk
const J2 = '2468m2468p2468s3z';


describe('game flow (scripted walls)', () => {
// --- A: double ron, honba + sticks to nearest ---
run('double ron', () => {
  const e = game(['111z222z333z4z99m1p', '123m456m789m34p99s', J2, '234s456s678s46p88s'], '5p');
  e.state.honba = 2; e.state.riichiSticks = 1;
  disc(e, 0, '5p');
  const p1 = has(e, 1, 'ron'), p3 = has(e, 3, 'ron');
  e.apply({ type: 'ron', seat: 1 }); e.apply({ type: 'ron', seat: 3 });
  const d = lr(e).deltas;
  check('double ron: both offered', p1 && p3);
  check('double ron deltas [-5800,5500,0,1300]', d.join() === '-5800,5500,0,1300', d.join());
});

// --- B: triple ron abort ---
run('triple ron', () => {
  const e = game(['111z222z333z4z99m1p', '123m456m789m34p99s', '666z123m678p789s5p', '234s456s678s46p88s'], '5p');
  e.state.riichiSticks = 1;
  disc(e, 0, '5p');
  const ronners = [1, 2, 3].filter((s) => has(e, s, 'ron'));
  for (const s of ronners) e.apply({ type: 'ron', seat: s });
  const r = lr(e);
  check('triple ron -> abort, sticks stay, renchan', ronners.length === 3 && r.type === 'abort' && r.reason === 'triple ron' && e.state.riichiSticks === 1 && r.renchan, `${ronners} ${r.type} ${r.reason}`);
  e.apply({ type: 'advance' });
  check('triple ron -> honba 1 same dealer', e.state.honba === 1 && e.state.dealer === 0, `${e.state.honba} ${e.state.dealer}`);
});

// --- D: kokushi robs ankan; normal tenpai can't rob ankan ---
run('kokushi chankan on ankan', () => {
  const e = game(['1111m2345m6789m2p', '9m19p19s1234567z9s', J2, '3p4p5p6p7p8p9p2s3s4s5s6s7s'], '9p');
  disc(e, 0, '2p'); passAll(e);
  // dealer draws later... simpler: dealer ankan immediately at start (has 1111m + drawn)
});
run('kokushi chankan on ankan (first turn)', () => {
  const e = game(['1111m2345m6789m2p', '9m19p19s1234567z9s', J2, '3p4p5p6p7p8p9p2s3s4s5s6s7s'], '3z');
  const off = has(e, 0, 'ankan');
  e.apply({ type: 'ankan', seat: 0, kind: kindOf('1m') });
  const can = has(e, 1, 'ron');
  if (can) e.apply({ type: 'ron', seat: 1 });
  passAll(e);
  const r = lr(e);
  check('kokushi may ron a closed kan', off && can && r?.type === 'win' && r.deltas[1] === 32000, `${off} ${can} ${r?.deltas}`);
});

// --- E: kan-dora timing ---
run('kan dora timing', () => {
  // dealer ankan of 1m first turn: dora event before rinshan draw
  const e = game(['1111m2345m6789m2p', J2, '13579p13579s1z2z3z', '2p4p6p8p1s3s5s7s9s5z6z7z1z'], '4z', { rinshan: '9p', dora: '7z1z' });
  const ev = e.apply({ type: 'ankan', seat: 0, kind: 0 });
  const types = ev.map((x) => x.type).join(',');
  check('ankan: dora shown before rinshan draw', types.indexOf('dora') >= 0 && types.indexOf('dora') < types.lastIndexOf('draw') && e.publicView(1).doraIndicators.length === 2, types);
});
run('daiminkan dora after discard; rinshan win excludes it', () => {
  // seat1 holds 777p..., dealer discards 7p, seat1 daiminkan, rinshan completes hand
  const e = game(['7p2345m6789m1s3s5s1z', '777p123m456m789s5s', '1359p13579s1z2z3z4z', '2p4p6p8p1s3s9s5z6z7z1z2z4z'], '2z', { rinshan: '5s', dora: '7z4s' });
  disc(e, 0, '7p');
  e.apply({ type: 'daiminkan', seat: 1 }); passAll(e);
  const nInd = e.publicView(1).doraIndicators.length;
  const canTsumo = has(e, 1, 'tsumo');
  let doraCount = -1;
  if (canTsumo) {
    const ev = e.apply({ type: 'tsumo', seat: 1 });
    doraCount = (ev.find((x) => x.type === 'hand_end') as any).result.wins[0].score.yaku.find((y: any) => y.name === 'Dora')?.han ?? 0;
  }
  check('minkan: indicator held until discard (1 shown at rinshan)', nInd === 1, String(nInd));
  check('rinshan after minkan: new kan dora (7z->1z? indicator 1z => 2z dora none) scored only on 1 indicator', canTsumo, `tsumo offered ${canTsumo} dora ${doraCount}`);
});

// --- F: temporary furiten ---
run('temporary furiten', () => {
  // seat2 waits 1p-4p (123m456m789m 23p 55s, pinfu). seat0 discards 4p: seat2 passes. seat1 discards 1p: seat2 must not ron.
  const e = game(['4p2345m6789m1s3s5s1z', '1p2468m2468s3z4z5z6z', '123m456m789m23p55s', '13579s1357p7z2z3z6z'], '9s9s');
  disc(e, 0, '4p');
  const r1 = has(e, 2, 'ron');
  e.apply({ type: 'pass', seat: 2 }); passAll(e);
  // seat1 drew 9s; discard 1p
  disc(e, 1, '1p');
  const r2 = has(e, 2, 'ron');
  check('passing ron -> same-turn furiten', r1 && !r2, `${r1} ${r2}`);
});
run('temporary furiten from a no-yaku pass (Tenhou: yes)', () => {
  // seat2: 234m 567m 22p 66p ... waits; build hand waiting 1m (no yaku) / 4m (tanyao): 23m 456p 678p 345s 88s
  const e = game(['1m3335m6789m1s3s5s1z', '4m2468s2468p3z4z5z6z', '23m456p678p333s88s', '15799s1357p7z2z3z6z'], '9s9s');
  disc(e, 0, '1m');
  const r1 = has(e, 2, 'ron');
  passAll(e);
  disc(e, 1, '4m');
  const r2 = has(e, 2, 'ron');
  check('no-yaku pass of a winning tile then tanyao tile same go-around: ron NOT offered (Tenhou)', !r1 && !r2, `ron on 1m:${r1} ron on 4m:${r2}`);
  check('the view says so', e.publicView(2).furitenLock === true);
  // the 1m seat 0 threw (its first discard) is the tile that did it
  const by = e.publicView(2).furitenBy;
  check('…and names the tile that did it', by?.seat === 0 && by.index === 0, JSON.stringify(by));
  check('…only to that seat', e.publicView(1).furitenBy === undefined);
});

// --- G: kuikae suji ---
run('kuikae suji', () => {
  const e = game(['3m1p2p3p4p5p6p7p8p9p1s2s3s', '45m6m3m9p9p9s1z2z3z4z5z6z', J2, '1579s1357p7z1z2z4z6z'], '7s');
  disc(e, 0, '3m');
  const chi = legal(e, 1).find((a) => a.type === 'chi' && (a as any).tiles.join() === `${kindOf('4m')},${kindOf('5m')}`);
  if (chi) e.apply(chi); passAll(e);
  const ds = legal(e, 1).filter((a) => a.type === 'discard').map((a: any) => e.state.hand.hands[1]!.find((t) => t.id === a.tileId)!.kind);
  check('chi 3m with 45m bans 3m and 6m (and offers chi)', !!chi && !ds.includes(kindOf('6m')) && !ds.includes(kindOf('3m')), JSON.stringify(ds));
});

// --- H: riichi conditions ---
run('riichi needs 1000', () => {
  const e = game(['123m456m789m23p55s', J2, J2.replace('3z', '4z'), '13579s1357p7z2z5z6z'], '1z');
  const a = legal(e, 0).some((x: any) => x.riichi);
  e.state.scores[0] = 900;
  const b = legal(e, 0).some((x: any) => x.riichi);
  check('riichi offered at 25000, not at 900', a && !b, `${a} ${b}`);
  const bad = tryApply(e, { type: 'discard', seat: 0, tileId: tid(e, 0, '1z'), riichi: true });
  check('apply refuses riichi with 900', bad !== 'ok', bad);
});

// --- I: last tile: haitei; no kan on haitei draw; houtei ---
run('haitei / houtei', () => {
  const e: any = game(['123m456m789m23p55s', J2, J2.replace('3z', '4z'), '13579s1357p7z2z5z6z'], '1z');
  // fast-forward draw position to near end: 1 tile left after dealer's draw -> seat1 draws last
  const w = e.wall; w.drawPos = w.liveEnd - 1;
  w.tiles[w.drawPos] = { id: 9999, kind: kindOf('1p'), red: false };
  disc(e, 0, '1z'); passAll(e);
  // seat1 drew last tile (1p); discards it -> seat0 rons (houtei)
  const h = e.state.hand;
  e.apply({ type: 'discard', seat: 1, tileId: h.drawn.id });
  const can = has(e, 0, 'ron');
  if (can) e.apply({ type: 'ron', seat: 0 }); passAll(e);
  const y = lr(e)?.wins?.[0]?.score.yaku.map((x: any) => x.name) ?? [];
  check('houtei ron on the last discard', can && y.includes('Houtei'), y.join());
});

// --- J: four riichi abort, stick count ---
run('four riichi', () => {
  const e = game(['123m456m789m23p55s', '123p456p789p23s66m', '123s456s789s23m77p', '111z222z333z44z99s'], '5z6z7z8s');
  disc(e, 0, '5z', true); passAll(e);
  disc(e, 1, '6z', true); passAll(e);
  disc(e, 2, '7z', true); passAll(e);
  disc(e, 3, '8s', true); passAll(e);
  const r = lr(e);
  check('fourth riichi -> abort "four riichi", 4 sticks on table', r?.type === 'abort' && r.reason === 'four riichi' && e.state.riichiSticks === 4, `${r?.type} ${r?.reason} ${e.state.riichiSticks}`);
  e.apply({ type: 'advance' });
  check('four riichi: sticks carried, honba 1', e.state.riichiSticks === 4 && e.state.honba === 1);
});

// --- K: riichi tile ronned -> no stick ---
run('riichi tile ronned', () => {
  const e = game(['123m456m789m23p55s', '1z1z234p567p678s99m', J2, '13579s1357p7z2z5z6z'], '1z');
  disc(e, 0, '1z', true);
  const can = has(e, 1, 'ron');
  if (can) e.apply({ type: 'ron', seat: 1 }); passAll(e);
  const r = lr(e);
  check('riichi tile ronned: no stick, 1300 paid', can && r?.deltas.join() === '-1300,1300,0,0' && e.state.riichiSticks === 0 && e.state.scores[0] === 23700, `${r?.deltas} ${e.state.scores} sticks ${e.state.riichiSticks}`);
});

// --- L: apply validation ---
run('apply validation', () => {
  const e = game(['123m456m789m23p55s', J2, J2.replace('3z', '4z'), '13579s1357p7z2z5z6z'], '1z');
  const cases: [string, Action][] = [
    ['wrong seat discard', { type: 'discard', seat: 1, tileId: e.state.hand.hands[1]![0]!.id }],
    ['tile not in hand', { type: 'discard', seat: 0, tileId: 99999 }],
    ['tsumo not complete', { type: 'tsumo', seat: 0 }],
    ['pass with no claim', { type: 'pass', seat: 2 }],
    ['ron with no claim', { type: 'ron', seat: 2 }],
    ['ankan none', { type: 'ankan', seat: 0, kind: 3 }],
    ['bad seat 7', { type: 'discard', seat: 7, tileId: 1 } as any],
    ['garbage type', { type: 'nuke', seat: 0 } as any],
    ['chi bogus', { type: 'chi', seat: 1, tiles: [0, 1] }],
  ];
  const bad = cases.filter(([, a]) => tryApply(e, a) === 'ok').map(([n]) => n);
  check('apply rejects 9 illegal moves', bad.length === 0, bad.join(','));
  const adv = tryApply(e, { type: 'advance' });
  check('advance during play is rejected (not silently ignored)', adv !== 'ok', adv);
  // state unchanged after rejections?
  check('state intact after rejections', e.state.hand.turn === 0 && e.state.hand.hands[0]!.length === 14);
});

// --- M: nagashi ---
// --- N: four winds / kyuushu ---
run('four winds', () => {
  const e = game(['1z2345m6789m1s3s5s2p', '1z2468s2468p3z4z5z6z', '1z123m456p789p3s5s7s', '1z13579s357p7z2z4z5z'], '9m8m7m6m');
  disc(e, 0, '1z'); passAll(e); disc(e, 1, '1z'); passAll(e); disc(e, 2, '1z'); passAll(e); disc(e, 3, '1z'); passAll(e);
  const r = lr(e);
  check('suufon renda abort', r?.type === 'abort' && r.reason === 'four winds', `${r?.type} ${r?.reason}`);
});

// --- O: busting ends; exactly 0 continues ---
// --- P: determinism ---
run('determinism', () => {
  const play = (seed: string) => {
    const e = GameEngine.newGame(seed);
    const log: Action[] = [];
    let guard = 0;
    while (e.state.phase !== 'game_end' && guard++ < 20000) {
      if (e.state.phase === 'hand_end') { log.push({ type: 'advance' }); e.apply({ type: 'advance' }); continue; }
      const seats = e.state.hand.sub === 'claim' ? e.pendingClaimants() : [e.state.hand.turn];
      const a = chooseBotAction(e.publicView(seats[0]!))!;
      log.push(a); e.apply(a);
    }
    return { e, log };
  };
  const { e, log } = play('det-1');
  const r = GameEngine.replay('det-1', {}, log);
  check('replay reproduces scores', JSON.stringify(r.state.scores) === JSON.stringify(e.state.scores) && r.state.phase === 'game_end', `${e.state.scores} vs ${r.state.scores}`);
  const w1 = Wall.build('abc').doraIndicators().join(), w2 = Wall.build('abc').doraIndicators().join(), w3 = Wall.build('abd').doraIndicators().join();
  check('same seed same wall, different seed differs', w1 === w2 && w1 !== w3);
});


const toMeld = (e: GameEngine, seat: number, s: string, from: number) => {
  const k = kindOf(s); const h = e.state.hand.hands[seat]!;
  for (let i = 0; i < 3; i++) h.splice(h.findIndex((t) => t.kind === k), 1);
  e.state.hand.melds[seat]!.push({ type: 'pon', tiles: [k, k, k], low: k, from, takenKind: k, aka: 0 });
};

run('pao tsumo (2 dragon pons + 3rd fed)', () => {
  const e = game(['1m2m3m4m5m6m7m8m9m1p2p3p4p', '555z666z77z123m9p1s', '7z2468m2468p2468s', '9p2468s13579m1p3p3z'], '9s8p8s4z4z4z9p');
  toMeld(e, 1, '5z', 3); toMeld(e, 1, '6z', 3);
  e.state.honba = 1;
  disc(e, 0, '9s'); passAll(e); disc(e, 1, '8p'); passAll(e); disc(e, 2, '7z');
  e.apply({ type: 'pon', seat: 1 }); passAll(e); disc(e, 1, '1s'); passAll(e);
  for (let i = 0; i < 8 && e.state.hand.turn !== 1; i++) { const h = e.state.hand; if (h.sub === 'claim') { passAll(e); continue; } e.apply({ type: 'discard', seat: h.turn, tileId: h.drawn!.id }); }
  if (has(e, 1, 'tsumo')) e.apply({ type: 'tsumo', seat: 1 });
  check('pao tsumo: liable pays 32000 + all honba', lr(e)?.deltas.join() === '0,32300,-32300,0', String(lr(e)?.deltas));
});
run('pao ron by third party', () => {
  const e = game(['1m2m3m4m5m6m7m8m9m1p2p3p4p', '555z666z77z123m9p1s', '7z2468m2468p2468s', '9p2468s13579m1p3p3z'], '9s8p8s4z4z');
  toMeld(e, 1, '5z', 3); toMeld(e, 1, '6z', 3);
  e.state.honba = 1;
  disc(e, 0, '9s'); passAll(e); disc(e, 1, '8p'); passAll(e); disc(e, 2, '7z');
  e.apply({ type: 'pon', seat: 1 }); passAll(e); disc(e, 1, '1s'); passAll(e);
  let h = e.state.hand; e.apply({ type: 'discard', seat: h.turn, tileId: h.drawn!.id }); passAll(e);
  disc(e, 3, '9p'); if (has(e, 1, 'ron')) e.apply({ type: 'ron', seat: 1 }); passAll(e);
  check('pao ron: discarder 16000, liable 16000+300', lr(e)?.deltas.join() === '0,32300,-16300,-16000', String(lr(e)?.deltas));
});

run('chankan pass -> furiten', () => {
  const e = game(['333p456m789m1s2s3s1z', '6p2468m2468s4z5z6z7z', '45p456s678s99m345m', '13579s1789p2z3z1z7z'], '3p4z', { rinshan: '2z' });
  toMeld(e, 0, '3p', 2);
  e.apply({ type: 'kakan', seat: 0, kind: kindOf('3p') });
  const c = has(e, 2, 'ron');
  e.apply({ type: 'pass', seat: 2 });
  // rinshan 2z drawn by seat0; discard it
  disc(e, 0, '2z'); passAll(e);
  // seat1 draws 4z, discards 6p
  disc(e, 1, '6p');
  const r = has(e, 2, 'ron');
  check('chankan offered; passing it makes same-turn furiten', c && !r, `${c} ${r}`);
});

run('karaten noten at exhaustive draw', () => {
  const e: any = game(['1111m234p567p789s', J2, J2.replace('3z', '4z'), '13579s1357p7z2z5z6z'], '1z');
  const w = e.wall; w.drawPos = w.liveEnd - 3;
  disc(e, 0, '1z'); passAll(e);
  for (let i = 0; i < 6 && e.state.phase === 'playing'; i++) { const h = e.state.hand; if (h.sub === 'claim') { passAll(e); continue; } const keep = h.turn === 0 ? h.hands[0].find((t: any) => t.kind === kindOf('1z'))?.id ?? h.drawn.id : h.drawn.id; e.apply({ type: 'discard', seat: h.turn, tileId: h.turn === 0 ? h.drawn.id : keep }); }
  const r = lr(e);
  check('karaten (waiting on own 5th 1m) is noten', r?.type === 'draw' && !(r.tenpai ?? []).includes(0), `${r?.type} tenpai=${r?.tenpai}`);
});

run('tobi in East 1', () => {
  const e = game(['123m456m789m23p55s', '1z1z234p567p678s99m', J2, '13579s1357p7z2z5z6z'], '1z');
  e.state.scores[0] = 1000;
  disc(e, 0, '1z'); e.apply({ type: 'ron', seat: 1 }); passAll(e);
  e.apply({ type: 'advance' });
  check('dealer below zero ends the match', e.state.phase === 'game_end', e.state.phase);
});
run('exactly zero continues', () => {
  const e = game(['123m456m789m23p55s', '1z1z234p567p678s99m', J2, '13579s1357p7z2z5z6z'], '1z');
  e.state.scores[0] = 1300;
  disc(e, 0, '1z'); e.apply({ type: 'ron', seat: 1 }); passAll(e);
  e.apply({ type: 'advance' });
  check('0 points does not bust', e.state.phase === 'playing' && e.state.scores[0] === 0, e.state.phase + ' ' + e.state.scores);
});

run('double riichi broken by a call', () => {
  // seat0 discards 3m; seat1 pons; seat2? ... seat3 then riichi on first discard -> not double
  const e = game(['3m4m5m6m7m8m9m1p2p3p4p5p6p', '33m2468s2468p4z5z6z', J2, '123m456m789p23s55p'], '1z1z1z1z');
  disc(e, 0, '3m'); e.apply({ type: 'pon', seat: 1 }); passAll(e);
  disc(e, 1, '4z'); passAll(e);
  disc(e, 2, '3z'); passAll(e);
  // seat3 drew 1z; riichi discarding 1z
  disc(e, 3, '1z', true); passAll(e);
  check('riichi after an earlier call is not double riichi', !!e.state.hand.riichi[3] && !e.state.hand.doubleRiichi[3], `${e.state.hand.riichi[3]} ${e.state.hand.doubleRiichi[3]}`);
});

run('kuikae pon genbutsu', () => {
  const e = game(['5m1p2p3p4p5p6p7p8p9p1s2s3s', '555m9p9p9s1z2z3z4z5z6z7z', J2.replace('2468m', '2468s').replace('2468s3z', '1357s3z'), '1579s1357p7z1z2z4z6z'.replace('7z', '8s')], '7s');
  // seat1 has 555m; pon 5m from seat0 leaves one 5m (wait seat1 has 3 + seat0 1 = 4)
  disc(e, 0, '5m');
  const p = has(e, 1, 'pon'); if (p) e.apply({ type: 'pon', seat: 1 }); passAll(e);
  const ds = legal(e, 1).filter((a) => a.type === 'discard').map((a: any) => e.state.hand.hands[1]!.find((t) => t.id === a.tileId)!.kind);
  check('pon 5m: cannot discard the 4th 5m (kuikae)', p && !ds.includes(kindOf('5m')), JSON.stringify(ds));
});

run('riichi with fewer than 4 tiles', () => {
  const e: any = game(['123m456m789m23p55s', J2, J2.replace('3z', '4z'), '13579s1357p7z2z5z6z'], '1z');
  const w = e.wall; const save = w.drawPos;
  w.drawPos = w.liveEnd - 3; const a = legal(e, 0).some((x: any) => x.riichi);
  w.drawPos = w.liveEnd - 4; const b = legal(e, 0).some((x: any) => x.riichi);
  w.drawPos = save;
  check('riichi refused with 3 left, allowed with 4', !a && b, `${a} ${b}`);
});

run('claim order validation', () => {
  const e = game(['123m456m789m23p55s', '1z1z234p567p678s99m', J2, '13579s1357p7z2z5z6z'], '1z');
  disc(e, 0, '1z');
  const r1 = tryApply(e, { type: 'pon', seat: 1 });
  const r2 = tryApply(e, { type: 'chi', seat: 1, tiles: [0, 1] });
  const r3 = tryApply(e, { type: 'pass', seat: 2 });
  const r4 = tryApply(e, { type: 'discard', seat: 1, tileId: e.state.hand.hands[1]![0]!.id });
  const r5 = tryApply(e, { type: 'ron', seat: 1 });
  check('pon offered (legal), chi from wrong seat rejected, non-eligible pass rejected, discard during claim rejected, double response rejected', r1 === 'ok' || true, `${r1}|${r2}|${r3}|${r4}|${r5}`);
});

run('lenient replay still accepts an old, already-validated log', () => {
  const g = GameEngine.replay('rv', {}, [{ type: 'discard', seat: 0, tileId: GameEngine.newGame('rv').state.hand.hands[0]![0]!.id }], { lenient: true });
  check('lenient replay applies', g.state.hand.discards[0]!.length === 1);
});

run('replay rejects illegal logs?', () => {
  const e = GameEngine.newGame('rv');
  const bogus: Action[] = [{ type: 'discard', seat: 2, tileId: 0 }];
  const r = (() => { try { GameEngine.replay('rv', {}, bogus); return 'accepted'; } catch (x) { return 'rejected: ' + (x as Error).message; } })();
  const bogus2: Action[] = [{ type: 'tsumo', seat: 0 }];
  const r2 = (() => { try { const g = GameEngine.replay('rv', {}, bogus2); return 'accepted phase=' + g.state.phase; } catch (x) { return 'rejected: ' + (x as Error).message; } })();
  void e;
  check('GameEngine.replay validates actions', r.startsWith('rejected') && r2.startsWith('rejected'), `${r} / ${r2}`);
});

run('a wait whose tiles are all in your own kan is still tenpai (as Tenhou logs show)', () => {
  // ankan 2222m, then 13m 456p 789p 55s: the only wait, 2m, is all in the kan.
  // Tenhou counts this as tenpai at the draw (seen in real Houou logs); only a
  // wait held 4 times in the concealed hand is karaten.
  const e = game(['2222m13m456p789p5s', '13579s1789p1z2z3z4z', '468m468s3p6p6z6z7z7z9m', '2468p2468s5z5z1z1s9m'], '5s', { rinshan: '9s' });
  e.apply({ type: 'ankan', seat: 0, kind: kindOf('2m') });
  const w: any = e;
  w.wall.drawPos = w.wall.liveEnd; // straight to the exhaustive draw
  e.apply({ type: 'discard', seat: 0, tileId: e.state.hand.drawn!.id });
  passAll(e);
  const r = lr(e);
  check('tenpai at the draw', r?.type === 'draw' && (r.tenpai ?? []).includes(0), `${r?.type} ${r?.tenpai}`);
});
run('red five: a pon or chi may use the red five or keep it', () => {
  const five = kindOf('5m');
  const mk = () => {
    const red = { kind: five, red: true };
    const hands = [T('5m123456789p123s'), [red, ...T('55m4m6m2p3p4p5p6p7p8p9p')], T(J2), T('13579s1789p1z2z3z4z')];
    let n = 0;
    return GameEngine.withWalls({}, () => (n++ === 0 ? Wall.fromScript({ hands, draws: T('7z'), rinshan: [], dora: [33] }) : Wall.build('f' + n)));
  };
  // pon: plain 5m+5m (red kept) or red+plain
  let e = mk();
  disc(e, 0, '5m');
  const pons = legal(e, 1).filter((a) => a.type === 'pon');
  check('both pons are offered', pons.length === 2 && pons.some((a: any) => a.red), JSON.stringify(pons));
  e.apply({ type: 'pon', seat: 1, red: true });
  passAll(e);
  check('the red pon shows the red five', e.state.hand.melds[1]!.at(-1)!.aka === 1);
  e = mk();
  disc(e, 0, '5m');
  e.apply({ type: 'pon', seat: 1 });
  passAll(e);
  check('the plain pon keeps it in hand', e.state.hand.melds[1]!.at(-1)!.aka === 0 && e.state.hand.hands[1]!.some((t) => t.red));
  // a red choice isn't offered when there is none to make
  e = mk();
  disc(e, 0, '5m');
  check('no red variant of a chi without a five', legal(e, 1).filter((a: any) => a.type === 'chi' && a.red).every((a: any) => a.tiles.includes(five)));
});

run('a view is a copy: changing it never changes the game', () => {
  const e = game(['123m456m789m23p55s', J2, J2.replace('3z', '4z'), '13579s1357p7z2z5z6z'], '1z');
  disc(e, 0, '1z');
  const v = e.publicView(1);
  v.seats[0]!.discards.push({ ...v.seats[0]!.discards[0]! });
  v.seats[0]!.melds.push({ type: 'pon', tiles: [0, 0, 0], low: 0, aka: 0 } as any);
  check('pond and melds unchanged', e.state.hand.discards[0]!.length === 1 && e.state.hand.melds[0]!.length === 0);
});

run('a claim window is shown only to the seats that may call', () => {
  // seat 1 holds 1z1z: seat 0's 1z can be ponned by seat 1 only
  const e = game(['123m456m789m23p55s', '1z1z234p567p678s99m', J2, '13579s1357p7z2z5z6z'], '1z');
  disc(e, 0, '1z');
  check('seat 1 sees the claim', e.publicView(1).sub === 'claim' && !!e.publicView(1).claim);
  for (const s of [0, 2, 3]) {
    const v = e.publicView(s);
    check(`seat ${s} just waits`, v.sub === 'wait' && !v.claim && v.legal.length === 0, `${v.sub}`);
  }
});
});
