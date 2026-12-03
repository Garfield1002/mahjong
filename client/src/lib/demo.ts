/** A canned mid-game view for demo mode (?demo) — used for UI screenshots. */

import type { PlayerView, Action, LobbyState } from '@mahjong/shared';

export const demoLobby: LobbyState = {
  table: 'k7p2qx',
  players: [
    { seat: 0, name: 'You', connected: true },
    { seat: 1, name: 'Mika', connected: true },
    { seat: 2, name: 'Ken', connected: true },
  ],
  host: 0,
  started: false,
  rules: {
    aka: 1,
    kuitan: true,
    startPoints: 25000,
    returnPoints: 30000,
    uma: [20, 10, -10, -20],
    length: 'hanchan',
    tobi: true,
    doubleYakuman: false,
  },
};

let _id = 100;
const t = (kind: number, red = false) => ({ kind, red, id: _id++ });
const d = (kind: number, o: Partial<{ red: boolean; tsumogiri: boolean; riichi: boolean; calledBy: number }> = {}) => ({
  kind,
  red: false,
  tsumogiri: false,
  riichi: false,
  ...o,
});

// your hand: 123m 456m 789m 44s 22p + drawn 0s (red five sou)
const hand = [
  t(0), t(1), t(2),
  t(3), t(4), t(5),
  t(6), t(7), t(8),
  t(21), t(21),
  t(10), t(10),
];
const drawn = t(22, true);
hand.push(drawn);

const legal: Action[] = hand.map((tile) => ({
  type: 'discard',
  seat: 0,
  tileId: tile.id,
  ...(tile.id === drawn.id ? { riichi: true } : {}),
}));

export const demoView: PlayerView = {
  you: 0,
  phase: 'playing',
  roundWind: 27,
  kyoku: 1,
  honba: 1,
  riichiSticks: 1,
  dealer: 0,
  turn: 0,
  sub: 'action',
  doraIndicators: [9], // 1p -> dora 2p
  wallRemaining: 42,
  seats: [
    {
      seat: 0,
      name: 'You',
      score: 27000,
      handCount: 14,
      riichi: false,
      melds: [],
      discards: [d(28), d(31), d(13, { tsumogiri: true }), d(18), d(33)],
      hand,
      drawnId: drawn.id,
    },
    {
      seat: 1,
      name: 'Mika',
      score: 21000,
      handCount: 13,
      riichi: true,
      melds: [],
      discards: [d(8), d(17), d(2), d(30, { riichi: true }), d(5, { tsumogiri: true }), d(16)],
    },
    {
      seat: 2,
      name: 'Ken',
      score: 28000,
      handCount: 10,
      riichi: false,
      melds: [{ type: 'pon', tiles: [33, 33, 33], low: 33, aka: 0, from: 3, takenKind: 33 }],
      discards: [d(0), d(9), d(26), d(27)],
    },
    {
      seat: 3,
      name: 'Aya',
      score: 24000,
      handCount: 13,
      riichi: false,
      melds: [{ type: 'chi', tiles: [21, 22, 23], low: 21, from: 2, takenKind: 22 }],
      discards: [d(19), d(20), d(1), d(3, { calledBy: 2 }), d(12)],
    },
  ],
  legal,
};

// a pon claim window (to preview the floating call prompt)
export const demoCall: PlayerView = {
  ...demoView,
  sub: 'claim',
  turn: 1,
  claim: { tile: { kind: 10, red: false, id: 777 }, from: 1, kinds: ['pon'] },
  legal: [
    { type: 'pon', seat: 0 },
    { type: 'pass', seat: 0 },
  ],
};

// the busiest prompt: ron, pon and two chi on one tile (layout checks)
export const demoMultiCall: PlayerView = {
  ...demoCall,
  // a hand that really holds every offered call: 1p 3p 4p for the chis, 2p 2p for the pon
  seats: demoCall.seats.map((st) =>
    st.seat === demoCall.you
      ? { ...st, drawnId: undefined, hand: [0, 1, 2, 9, 10, 10, 11, 12, 18, 19, 20, 27, 27].map((kind, i) => ({ kind, red: false, id: 500 + i })) }
      : st,
  ),
  claim: { tile: { kind: 10, red: false, id: 777 }, from: 3, kinds: ['ron', 'pon', 'chi'] },
  legal: [
    { type: 'ron', seat: 0 },
    { type: 'pon', seat: 0 },
    { type: 'chi', seat: 0, tiles: [9, 11] },
    { type: 'chi', seat: 0, tiles: [11, 12] },
    { type: 'pass', seat: 0 },
  ],
};

export const demoResult: PlayerView = {
  ...demoView,
  phase: 'hand_end',
  lastResult: {
    type: 'win',
    wins: [
      {
        seat: 0,
        from: 1,
        tsumo: false,
        // a clean concealed hand consistent with Riichi + Pinfu + Tanyao:
        // 2m3m(4m) 3p4p5p 6p7p8p 3s4s5s + 2p2p pair, win on 4m
        concealed: [
          { kind: 1, red: false }, { kind: 2, red: false },
          { kind: 11, red: false }, { kind: 12, red: false }, { kind: 13, red: false },
          { kind: 14, red: false }, { kind: 15, red: false }, { kind: 16, red: false },
          { kind: 20, red: false }, { kind: 21, red: false }, { kind: 22, red: false },
          { kind: 10, red: false }, { kind: 10, red: false },
        ],
        winTile: { kind: 3, red: false },
        melds: [],
        score: {
          agari: true,
          yaku: [
            { name: 'Riichi', han: 1 },
            { name: 'Pinfu', han: 1 },
            { name: 'Tanyao', han: 1 },
            { name: 'Dora', han: 1 },
            { name: 'Ura dora', han: 1 },
          ],
          han: 5,
          fu: 30,
          yakuman: 0,
          points: 13300,
          payments: { ron: 12300, riichiSticks: 1000 },
          dealer: true,
          limit: 'Mangan',
        },
        handPoints: 12000,
        honbaPoints: 300,
        stickPoints: 1000,
        ura: [11],
      },
    ],
    deltas: [13300, -12300, 0, 0],
    renchan: true,
  },
};

// an exhaustive draw: two seats tenpai, hands shown, noten payments
export const demoDraw: PlayerView = {
  ...demoView,
  phase: 'hand_end',
  lastResult: {
    type: 'draw',
    wins: [],
    tenpai: [0, 2],
    tenpaiHands: [
      {
        seat: 0,
        concealed: [1, 2, 3, 11, 12, 13, 14, 15, 16, 20, 21, 10, 10].map((kind) => ({ kind, red: false })),
        melds: [],
      },
      {
        seat: 2,
        concealed: [4, 4, 5, 6, 7, 27, 27, 27, 31, 31].map((kind) => ({ kind, red: false })),
        melds: [{ type: 'pon', tiles: [33, 33, 33], low: 33, from: 1, takenKind: 33 }],
      },
    ],
    deltas: [1500, -1500, 1500, -1500],
    renchan: true,
  },
};

// tenpai on 1m/4m, with a 1m in my own pond: the waits slip shows furiten
export const demoWaits: PlayerView = {
  ...demoView,
  turn: 2,
  legal: [],
  seats: demoView.seats.map((s) =>
    s.seat === demoView.you
      ? {
          ...s,
          drawnId: undefined,
          hand: [1, 2, 12, 13, 14, 24, 25, 26, 27, 27, 27, 28, 28].map((kind, i) => ({ kind, red: false, id: 300 + i })),
          // a late pond (three rows), so screenshots show the slip clear of it
          discards: [...s.discards, ...[30, 33, 8, 17, 22, 9, 31, 6, 15, 3].map((kind, i) => ({ kind, red: false, tsumogiri: i % 3 === 0, riichi: false })), { kind: 0, red: false, tsumogiri: true, riichi: false }],
        }
      : s,
  ),
};

// a tenpai hand that's complete on an available tile but has no yaku → the
// engine offers no Ron and tells us why (preview the explainer banner)
export const demoBlocked: PlayerView = {
  ...demoView,
  sub: 'claim',
  turn: 1,
  blockedWin: { tile: { kind: 22, red: false, id: 999 }, tsumo: false, reason: 'no-yaku' },
};

export const demoStandings: PlayerView = {
  ...demoView,
  phase: 'game_end',
  standings: [
    { seat: 0, score: 41000, placement: 1, finalPoints: 51 },
    { seat: 2, score: 28000, placement: 2, finalPoints: 8 },
    { seat: 3, score: 20000, placement: 3, finalPoints: -20 },
    { seat: 1, score: 11000, placement: 4, finalPoints: -39 },
  ],
};

// four calls: 8p pon, East pon, 2m kan, 5s pon; a 7p wait, and 7p just drawn
// (the busiest your area gets: 18 discards and four sets)
const fourHand = [t(15), t(15)];
export const demoFourCalls: PlayerView = {
  ...demoView,
  doraIndicators: [9, 25],
  wallRemaining: 5,
  seats: demoView.seats.map((s) =>
    s.seat !== 0
      ? s
      : {
          ...s,
          handCount: 2,
          hand: fourHand,
          drawnId: fourHand[1]!.id,
          melds: [
            { type: 'pon', tiles: [16, 16, 16], low: 16, aka: 0, from: 3, takenKind: 16 },
            { type: 'pon', tiles: [27, 27, 27], low: 27, aka: 0, from: 2, takenKind: 27 },
            { type: 'minkan', tiles: [1, 1, 1, 1], low: 1, aka: 0, from: 1, takenKind: 1 },
            { type: 'pon', tiles: [22, 22, 22], low: 22, aka: 0, from: 1, takenKind: 22 },
          ],
          discards: [30, 33, 21, 17, 5, 5, 4, 24, 9, 30, 29, 8, 0, 12, 19, 11, 24, 12].map((k) => d(k)),
        },
  ),
  legal: [{ type: 'tsumo', seat: 0 }, ...fourHand.map((x) => ({ type: 'discard' as const, seat: 0, tileId: x.id }))],
};
