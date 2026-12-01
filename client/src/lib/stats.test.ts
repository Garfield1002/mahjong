import { describe, it, expect } from 'vitest';
import { addGame, summary, type Record } from './stats';

const empty = (): Record => ({ games: 0, places: [0, 0, 0, 0], points: 0, hands: 0, wins: 0, dealIns: 0, winPoints: 0, best: null, seen: [] });
const standings = [
  { seat: 2, score: 41000, placement: 1, finalPoints: 51 },
  { seat: 0, score: 30000, placement: 2, finalPoints: 10 },
  { seat: 1, score: 20000, placement: 3, finalPoints: -20 },
  { seat: 3, score: 9000, placement: 4, finalPoints: -41 },
];
const win = (seat: number, from: number, points: number, extra = {}) => ({ seat, from, tsumo: seat === from, han: 3, fu: 30, points, limit: '', yakuman: 0, ...extra });
const history = [
  { wind: 27, kyoku: 1, honba: 0, type: 'win' as const, wins: [win(0, 1, 3900)], deltas: [3900, -3900, 0, 0] },
  { wind: 27, kyoku: 2, honba: 0, type: 'win' as const, wins: [win(2, 0, 12000, { limit: 'haneman', han: 6 })], deltas: [-12000, 0, 12000, 0] },
  { wind: 27, kyoku: 3, honba: 0, type: 'draw' as const, wins: [], deltas: [0, 0, 0, 0] },
  { wind: 27, kyoku: 4, honba: 0, type: 'win' as const, wins: [win(0, 0, 8000, { limit: 'mangan', han: 5 })], deltas: [8000, -2000, -2000, -4000] },
];

describe('your record', () => {
  it('adds a game: placement, points, wins, deal-ins, best hand', () => {
    const r = addGame(empty(), 't:0', 0, standings, history, 'x');
    expect(r.games).toBe(1);
    expect(r.places).toEqual([0, 1, 0, 0]);
    expect(r.points).toBe(10);
    expect([r.hands, r.wins, r.dealIns]).toEqual([4, 2, 1]);
    expect(r.best).toMatchObject({ points: 8000, limit: 'mangan' });
    const s = summary(r);
    expect(s.avgPlace).toBe(2);
    expect(s.winRate).toBe(0.5);
    expect(s.avgWin).toBe(6000);
  });
  it('counts a game once, however often its end is shown', () => {
    const once = addGame(empty(), 't:0', 0, standings, history);
    expect(addGame(once, 't:0', 0, standings, history)).toBe(once);
    expect(addGame(once, 't:1', 0, standings, history).games).toBe(2);
  });
  it("a yakuman beats any bigger-looking ordinary hand", () => {
    const r = addGame(empty(), 'a', 0, standings, [{ ...history[0]!, wins: [win(0, 1, 32000, { yakuman: 1 })] }, { ...history[0]!, wins: [win(0, 1, 48000, { limit: 'sanbaiman' })] }]);
    expect(r.best?.yakuman).toBe(1);
  });
});
