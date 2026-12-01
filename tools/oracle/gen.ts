// Random winning hands — biased toward yakuman, kans and rare yaku — scored by
// the engine, one JSON line each, for tools/oracle/compare.py to re-score.
// Generate random winning hands, score with the engine, emit JSONL for a differential check.
import { scoreHand, mulberry32, type CalledMeld } from '../../engine/src/index.ts';

const N = Number(process.argv[2] ?? 20000);
const rng = mulberry32(Number(process.argv[3] ?? 7));
const ri = (n: number) => Math.floor(rng() * n);
const pick = <T,>(a: T[]) => a[ri(a.length)]!;

function genStandard() {
  for (;;) {
    const counts = new Array(34).fill(0);
    // pool restriction for flush-y/honor-y hands
    const mode = ri(6);
    const suit = ri(3);
    const allowed = (k: number) => {
      if (mode === 0) return Math.floor(k / 9) === suit || k >= 27; // honitsu-ish
      if (mode === 1) return Math.floor(k / 9) === suit; // chinitsu-ish
      if (mode === 2) return k >= 27 || k % 9 === 0 || k % 9 === 8 || [19, 20, 21, 23, 32].includes(k); // yaochuu/green
      return true;
    };
    const sets: { t: 'shuntsu' | 'kotsu'; k: number }[] = [];
    let ok = true;
    for (let i = 0; i < 4 && ok; i++) {
      let tries = 0;
      for (;;) {
        if (++tries > 200) { ok = false; break; }
        const k = ri(34);
        if (!allowed(k)) continue;
        const seq = k < 27 && k % 9 <= 6 && ri(2) === 0 && allowed(k + 1) && allowed(k + 2);
        if (seq) {
          if (counts[k] < 4 && counts[k + 1] < 4 && counts[k + 2] < 4) {
            counts[k]++; counts[k + 1]++; counts[k + 2]++; sets.push({ t: 'shuntsu', k }); break;
          }
        } else if (counts[k] <= 1) { counts[k] += 3; sets.push({ t: 'kotsu', k }); break; }
      }
    }
    if (!ok) continue;
    let pair = -1;
    for (let tries = 0; tries < 100; tries++) { const k = ri(34); if (allowed(k) && counts[k] <= 2) { pair = k; break; } }
    if (pair < 0) continue;
    counts[pair] += 2;
    // melds
    const melds: CalledMeld[] = [];
    const conc = counts.slice();
    const nMelds = pick([0, 0, 0, 1, 1, 2, 2, 3, 4]);
    for (let i = 0; i < nMelds && i < 4; i++) {
      const s = sets[i]!;
      if (s.t === 'shuntsu') {
        melds.push({ type: 'chi', tiles: [s.k, s.k + 1, s.k + 2], low: s.k, from: 3, takenKind: s.k });
        conc[s.k]--; conc[s.k + 1]--; conc[s.k + 2]--;
      } else {
        const r = ri(4);
        const type = r === 0 ? 'pon' : r === 1 ? 'minkan' : r === 2 ? 'ankan' : 'pon';
        if (type !== 'pon' && conc[s.k] + (counts[s.k] - conc[s.k]) >= 4) { // need a 4th copy free
        }
        if (type !== 'pon') {
          // total copies must be <=4 : kotsu used 3, so 4th must be unused elsewhere
          if (counts[s.k] !== 3) { melds.push({ type: 'pon', tiles: [s.k, s.k, s.k], low: s.k, from: 2, takenKind: s.k }); conc[s.k] -= 3; continue; }
          melds.push({ type, tiles: [s.k, s.k, s.k, s.k], low: s.k, ...(type === 'minkan' ? { from: 1, takenKind: s.k } : {}) } as CalledMeld);
          conc[s.k] -= 3;
        } else {
          melds.push({ type: 'pon', tiles: [s.k, s.k, s.k], low: s.k, from: 2, takenKind: s.k });
          conc[s.k] -= 3;
        }
      }
    }
    const inHand: number[] = [];
    conc.forEach((c, k) => { for (let i = 0; i < c; i++) inHand.push(k); });
    const win = pick(inHand);
    return { conc, melds, win };
  }
}

function genChiitoi() {
  for (;;) {
    const ks = new Set<number>();
    const mode = ri(3);
    while (ks.size < 7) { const k = ri(34); if (mode === 1 && k < 27 && Math.floor(k / 9) !== 0) continue; ks.add(k); }
    const conc = new Array(34).fill(0);
    for (const k of ks) conc[k] = 2;
    return { conc, melds: [] as CalledMeld[], win: pick([...ks]) };
  }
}
function genKokushi() {
  const y = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
  const conc = new Array(34).fill(0);
  for (const k of y) conc[k] = 1;
  const p = pick(y); conc[p]++;
  return { conc, melds: [] as CalledMeld[], win: ri(3) === 0 ? p : pick(y) };
}

for (let i = 0; i < N; i++) {
  const r = ri(20);
  const h = r === 0 ? genKokushi() : r < 4 ? genChiitoi() : genStandard();
  const menzen = h.melds.every((m) => m.type === 'ankan');
  const tsumo = ri(2) === 0;
  const riichi = menzen && ri(2) === 0;
  const dbl = riichi && ri(8) === 0;
  const input = {
    concealed: h.conc,
    melds: h.melds,
    winTile: h.win,
    winType: tsumo ? ('tsumo' as const) : ('ron' as const),
    roundWind: 27 + ri(2),
    seatWind: 27 + ri(4),
    doraIndicators: Array.from({ length: 1 + ri(2) }, () => ri(34)),
    uraIndicators: riichi ? [ri(34)] : [],
    aka: 0,
    riichi: riichi && !dbl,
    doubleRiichi: dbl,
    ippatsu: riichi && ri(5) === 0,
    haitei: tsumo && ri(15) === 0,
    houtei: !tsumo && ri(15) === 0,
    rinshan: tsumo && h.melds.some((m) => m.type === 'minkan' || m.type === 'ankan') && ri(2) === 0,
    tenhou: tsumo && h.melds.length === 0 && ri(4) === 0,
    chiihou: false,
    chankan: false,
    honba: 0,
    riichiSticks: 0,
    kuitan: true,
  };
  if (input.haitei || input.houtei) input.ippatsu = false;
  if (input.rinshan) { input.haitei = false; input.ippatsu = false; } // any kan, your own included, ends ippatsu
  if ((input as any).tenhou) { if (input.seatWind !== 27) { (input as any).tenhou = false; (input as any).chiihou = true; } input.riichi = false; input.doubleRiichi = false; input.ippatsu = false; input.haitei = false; input.uraIndicators = []; }
  const res = scoreHand(input as any);
  console.log(JSON.stringify({ input, res: { agari: res.agari, han: res.han, fu: res.fu, yakuman: res.yakuman, points: res.points, yaku: res.yaku.map((y) => `${y.name}:${y.han}`) } }));
}
