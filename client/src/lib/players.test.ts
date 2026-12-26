import { describe, it, expect } from 'vitest';
import { counts, knownNames, rate, START, type Played } from './players';

let n = 0;
/** names from 1st to 4th; "*" marks a bot */
const game = (names: string, at = ++n): Played => ({
  id: `g${at}`,
  at: new Date(Date.UTC(2026, 0, at)).toISOString(),
  where: 'table',
  seats: names.split(' ').map((x, i) => ({ name: x.replace('*', ''), score: 40000 - i * 10000, final: [30, 10, -10, -30][i]!, ...(x.endsWith('*') ? { guest: true } : {}) })),
});
const elo = (l: Played[]) => Object.fromEntries(rate(l).players.map((p) => [p.name, Math.round(p.elo)]));

describe('ratings', () => {
  it('four even players: 1st gains most, the sum stays', () => {
    expect(elo([game('A B C D')])).toEqual({ A: 1520, B: 1507, C: 1493, D: 1480 });
    const many = rate([game('A B C D'), game('D A B C'), game('A C D B'), game('E A B C')]).players;
    expect(many.reduce((a, p) => a + p.elo - START, 0)).toBeCloseTo(0);
  });
  it('beating a stronger player is worth more', () => {
    const l = [game('A B C D'), game('A B C D'), game('A B C D')];
    const up = (names: string) => rate([...l, game(names)]).change.get(`g${n}`)!;
    expect(up('D B C A').get('d')!.by).toBeGreaterThan(up('A B C D').get('a')!.by);
  });
  it('bots and unnamed seats neither have a rating nor give one', () => {
    expect(elo([game('X* A East B')])).toEqual({ A: 1507, B: 1493 });
    expect(counts(game('A X* Y* Z*'))).toBe(false);
  });
  it('a name is a player however it is typed; the same name twice is nobody', () => {
    const p = rate([game('Ken B C D'), game('ken B C D')]).players;
    expect(p.length).toBe(4);
    expect(p.find((x) => x.key === 'ken')).toMatchObject({ name: 'ken', games: 2, places: [2, 0, 0, 0], points: 60 });
    expect(elo([game('A A B C')])).toEqual({ B: 1507, C: 1493 });
  });
  it('games count in date order, and a newcomer has no line before their first', () => {
    const a = game('A B C D'), b = game('E A B C');
    const r = rate([b, a]);
    expect(r.games).toEqual([a, b]);
    expect(r.players.find((p) => p.name === 'E')!.elos[0]).toBeNull();
    expect(r.players.every((p) => p.elos.length === 2)).toBe(true);
    expect(r.players.find((p) => p.name === 'A')!.against.get('b')).toEqual({ ahead: 2, behind: 0 });
  });
  it('known names, the latest first', () => {
    expect(knownNames([game('A B C D'), game('E A X* North')])).toEqual(['E', 'A', 'B', 'C', 'D']);
  });
});
