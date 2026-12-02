/**
 * The course: ten short lessons for someone who has never played, then a
 * practice game. See runner.ts for how a lesson plays. At the table you are
 * East (the dealer); Mika sits on your right, Ken across, Aya on your left.
 * The others discard what they draw, so each deal's `draws` decides what they
 * throw: yours are draws 0, 4, 8…, Mika's 1, 5…, Ken's 2, 6…, Aya's 3, 7…
 * (until someone calls, which shifts the order).
 */
import type { Action, PlayerView } from '@mahjong/engine';
import { type Lesson, type Ui, kind, discardOf, isDiscardOf } from './runner';

const legal = (v: PlayerView, type: Action['type']) => v.legal.find((a) => a.type === type)!;
const must = (type: Action['type'], nope: string) => (a: Action) => (a.type === type ? true : nope);
const kindOf = (v: PlayerView, id: number): number | undefined => v.seats[0]!.hand?.find((t) => t.id === id)?.kind;
/** the app tour: exactly this tile queued (a string: the coach's correction) */
function queuedOnly(ui: Ui, v: PlayerView, k: number): boolean | string {
  const ks = ui.queued.map((id) => kindOf(v, id));
  if (ks.length === 1 && ks[0] === k) return true;
  return ks.length ? 'Just the lit tile: double-tap a queued tile again to take it back.' : false;
}
/** the app tour: the group holding both green dragons */
const greenGroup = (ui: Ui, v: PlayerView) => ui.groups.find((g) => g.tiles.filter((id) => kindOf(v, id) === kind('6z')).length === 2);
/** lesson 5: the first lonely tile still in your hand (winds first) */
const lonely = (v: PlayerView): number | undefined => [kind('4z'), kind('1z'), kind('9m')].find((k) => (v.seats[0]!.hand ?? []).some((t) => t.kind === k));

export const LESSONS: Lesson[] = [
  // ---------------------------------------------------------------- 1
  {
    id: 'tiles',
    title: 'The tiles',
    blurb: 'Three suits, winds and dragons',
    beats: [
      {
        kind: 'card',
        title: 'Three suits, 1 to 9',
        body: [
          'Mahjong is played with 136 tiles. Most belong to three suits, numbered 1 to 9: characters, circles and bamboo.',
          'There are four copies of every tile.',
        ],
        tiles: ['123456789m', '123456789p', '123456789s'],
      },
      {
        kind: 'card',
        title: 'Honours: winds and dragons',
        body: [
          'The four winds — East, South, West, North — and the three dragons — white, green, red. They have no numbers, so they never make a run.',
          'The 1s and 9s of each suit are called terminals; with the honours, they are the "edge" tiles. The 2 to 8 are the middle tiles.',
        ],
        tiles: ['1234z', '567z'],
      },
      {
        kind: 'quiz',
        q: 'Which one is the 3 of bamboo?',
        options: ['3m', '3s', '3p'],
        tiles: true,
        answer: 1,
        why: 'Bamboo tiles show sticks. The first is the 3 of characters, the last the 3 of circles.',
      },
      {
        kind: 'quiz',
        q: 'Which one is a dragon?',
        options: ['1z', '6z', '9m'],
        tiles: true,
        answer: 1,
        why: 'The green dragon (發). The first is the East wind, the last the 9 of characters.',
      },
    ],
  },

  // ---------------------------------------------------------------- 2
  {
    id: 'hand',
    title: 'A winning hand',
    blurb: 'Four sets and a pair',
    beats: [
      {
        kind: 'card',
        title: 'Four sets and a pair',
        body: [
          'You hold 13 tiles. On your turn you draw one, then discard one. You win when your 14 tiles make four sets and a pair.',
          'A set is a run — three in a row in one suit — or a triplet — three of the same tile. A pair is two of the same.',
        ],
        tiles: ['456p', '777s 555z', '22m'],
      },
      {
        kind: 'quiz',
        q: 'Which of these is a set?',
        options: ['135p', '789s', '12m3p'],
        tiles: true,
        answer: 1,
        why: '7-8-9 of bamboo is a run. 1-3-5 skips numbers, and a run can’t mix suits.',
      },
      {
        kind: 'card',
        title: 'Your turn',
        body: [
          'Here is a hand: four sets already, and a lonely 7 of circles waiting for a partner. The others discard what they don’t want; you do the same.',
          'To discard, double-tap a tile, or drag it up onto the table.',
        ],
      },
      {
        kind: 'play',
        say: 'You drew the East wind. It makes nothing with your tiles: discard it.',
        spot: kind('1z'),
        expect: (a, v) => (isDiscardOf(a, v, [kind('1z')]) ? true : 'That tile belongs to a set. Discard the lonely East wind.'),
        ideal: (v) => discardOf(v, kind('1z')),
        after: 'Now the others play.',
      },
      {
        kind: 'play',
        say: 'You drew a 7 of circles: a pair with your other 7. Four sets and a pair — press Tsumo to win!',
        spot: kind('7p'),
        expect: must('tsumo', 'You have a winning hand: press Tsumo.'),
        ideal: (v) => legal(v, 'tsumo'),
      },
      {
        kind: 'card',
        title: 'Tsumo!',
        body: [
          'Winning on a tile you draw yourself is tsumo: everyone pays you.',
          'The result card lists what your hand scored. A closed hand that wins by tsumo always has at least one scoring pattern — more on those soon.',
        ],
      },
    ],
    deal: {
      hands: ['123m 456p 789s 234s 7p'],
      draws: '1z 9m 1p 9p 7p',
      dora: '3z',
    },
  },

  // ---------------------------------------------------------------- 3
  {
    id: 'discard',
    title: 'Choosing discards',
    blurb: 'Keep tiles that work together; win by ron',
    beats: [
      {
        kind: 'card',
        title: 'Keep what works together',
        body: [
          'Tiles next to each other (4-5), one apart (6-8) or in pairs can still become sets. A tile with no neighbours is the first to go.',
          'When you’re one tile from winning, you’re tenpai.',
        ],
        tiles: ['45s 68s 22p', '9m'],
      },
      {
        kind: 'play',
        say: 'Your 3-4 of bamboo just became a run. Which tile helps least? Find the one with no neighbours.',
        spot: kind('9m'),
        expect: (a, v) => (isDiscardOf(a, v, [kind('9m')]) ? true : 'That one still works with its neighbours. Look for the tile nothing is next to: the 9 of characters.'),
        ideal: (v) => discardOf(v, kind('9m')),
      },
      {
        kind: 'watch',
        say: 'You’re tenpai: one tile from winning. The slip by your hand shows your wait — a 7 of bamboo, to go between your 6 and 8 — and how many are left.',
        when: () => true,
      },
      {
        kind: 'play',
        say: 'Ken threw a 7 of bamboo: your winning tile! Press Ron.',
        spot: kind('7s'),
        expect: must('ron', 'That’s your winning tile: press Ron.'),
        ideal: (v) => legal(v, 'ron'),
      },
      {
        kind: 'card',
        title: 'Ron!',
        body: [
          'Winning on someone else’s discard is ron: the player who threw it pays the whole hand.',
          'Your hand had only middle tiles (2 to 8). That’s a scoring pattern called tanyao — you need one to win. Next: yaku.',
        ],
      },
    ],
    deal: {
      hands: ['234m 567p 34s 68s 22p 9m'],
      draws: '5s 1z 7s',
      dora: '3z',
    },
  },

  // ---------------------------------------------------------------- 4
  {
    id: 'yaku',
    title: 'Yaku',
    blurb: 'Why some winning hands can’t win',
    beats: [
      {
        kind: 'card',
        title: 'Every win needs a yaku',
        body: [
          'Four sets and a pair is the shape. To actually win, the hand also needs at least one yaku: a scoring pattern.',
          'A few you’ll use all the time:',
        ],
      },
      {
        kind: 'card',
        title: 'Common yaku',
        body: [
          'Riichi — declare that you’re one tile away, with a closed hand (lesson 6).',
          'Tanyao — only middle tiles, 2 to 8.',
          'Yakuhai — a triplet of dragons, or of your own wind or the round’s wind.',
          'Tsumo with a closed hand — win on your own draw without having called any tiles.',
          'Pinfu — a closed hand of runs, a pair that isn’t worth points, and a two-sided wait.',
        ],
        tiles: ['234m 567p 345s', '555z 777z', '111z'],
      },
      {
        kind: 'play',
        say: 'You’re already tenpai, waiting on a 7 of bamboo. Discard the North wind you drew.',
        spot: kind('4z'),
        expect: (a, v) => (isDiscardOf(a, v, [kind('4z')]) ? true : 'Keep your hand as it is: discard the North wind.'),
        ideal: (v) => discardOf(v, kind('4z')),
      },
      {
        kind: 'watch',
        say: 'Mika threw a 7 of bamboo: it completes your hand — but there’s no Ron button. Your hand has a 1-1-1 triplet and 9s, so no tanyao; no dragons; no riichi. No yaku, no ron.',
        spot: kind('7s'),
        when: (_v, evs) => evs.some((e) => e.type === 'discard' && e.seat === 1 && e.tile.kind === kind('7s')),
      },
      {
        kind: 'play',
        say: 'You drew the 7 of bamboo yourself. A closed hand winning by tsumo is a yaku: press Tsumo!',
        spot: kind('7s'),
        expect: must('tsumo', 'Tsumo is a yaku for a closed hand: press Tsumo.'),
        ideal: (v) => legal(v, 'tsumo'),
      },
      {
        kind: 'card',
        title: 'Plan for a yaku',
        body: [
          'Without a yaku, a closed hand can still win by tsumo — but not by ron. Riichi fixes that: it is a yaku on its own.',
        ],
      },
    ],
    deal: {
      hands: ['123m 789p 111s 68s 99s'],
      draws: '4z 7s 1p 9m 7s',
      dora: '3z',
    },
  },

  // ---------------------------------------------------------------- 5
  {
    id: 'calls',
    title: 'Calling: pon and chi',
    blurb: 'Take a discard to finish a set',
    beats: [
      {
        kind: 'card',
        title: 'Pon and chi',
        body: [
          'Pon: when anyone discards a tile you hold a pair of, you can take it to make a triplet.',
          'Chi: when the player on your left discards a tile that finishes a run of yours, you can take it.',
          'After a call you discard, and play goes on from you.',
        ],
        tiles: ['77z + 7z', '56p + 4p'],
      },
      {
        kind: 'card',
        title: 'An open hand',
        body: [
          'Called sets lie face up: your hand is open. You can’t declare riichi any more, and some yaku need a closed hand.',
          'So call toward a yaku. A triplet of dragons is a yaku even when called.',
          'Kan — four of a kind — works like pon; you then draw an extra tile.',
        ],
      },
      {
        kind: 'play',
        say: 'Start by discarding the lonely 9 of characters.',
        spot: kind('9m'),
        expect: (a, v) => (isDiscardOf(a, v, [kind('9m'), kind('1z'), kind('4z')]) ? true : 'Keep your pairs and runs: discard a lonely tile, like the 9 of characters.'),
        ideal: (v) => discardOf(v, kind('9m')),
      },
      {
        kind: 'play',
        say: 'Mika threw the red dragon. You have two: press Pon to take it.',
        spot: kind('7z'),
        expect: must('pon', 'A red dragon triplet is a yaku: press Pon.'),
        ideal: (v) => legal(v, 'pon'),
      },
      {
        kind: 'play',
        say: 'Your triplet is laid face up. Now discard: a lonely wind.',
        spot: lonely,
        expect: (a, v) => (isDiscardOf(a, v, [kind('1z'), kind('4z'), kind('9m')]) ? true : 'That one helps your hand. Discard a lonely wind.'),
        ideal: (v) => discardOf(v, (v.seats[0]!.hand ?? []).some((t) => t.kind === kind('4z')) ? kind('4z') : kind('1z')),
      },
      {
        kind: 'play',
        say: 'Aya, on your left, threw a 4 of circles. With your 5 and 6 it makes a run: press Chi.',
        spot: kind('4p'),
        expect: must('chi', 'Take the 4 of circles for your 5-6: press Chi.'),
        ideal: (v) => legal(v, 'chi'),
      },
      {
        kind: 'play',
        say: 'Discard your last lonely tile.',
        spot: lonely,
        expect: (a, v) => (isDiscardOf(a, v, [kind('1z'), kind('4z'), kind('9m')]) ? true : 'Keep your runs and pair: discard the lonely tile.'),
        ideal: (v) => {
          const lone = [kind('1z'), kind('4z'), kind('9m')].find((k) => (v.seats[0]!.hand ?? []).some((t) => t.kind === k))!;
          return discardOf(v, lone);
        },
      },
      {
        kind: 'watch',
        say: 'Tenpai, waiting on a 2 or 5 of bamboo. Your hand is open, but the red dragon triplet is a yaku, so you can still win.',
        when: () => true,
      },
      {
        kind: 'play',
        say: 'Mika threw a 5 of bamboo. Ron!',
        spot: kind('5s'),
        expect: must('ron', 'That’s your winning tile: press Ron.'),
        ideal: (v) => legal(v, 'ron'),
      },
    ],
    deal: {
      hands: ['77z 234m 56p 34s 88s 1z 4z'],
      draws: '9m 7z 9s 1p 4p 5s',
      dora: '3z',
    },
  },

  // ---------------------------------------------------------------- 6
  {
    id: 'riichi',
    title: 'Riichi',
    blurb: 'Declare you’re one tile away',
    beats: [
      {
        kind: 'card',
        title: 'Riichi',
        body: [
          'With a closed hand that is tenpai, you can declare riichi: you put 1,000 points on the table and announce you’re one tile away.',
          'Riichi is a yaku, so any closed tenpai hand can win by ron. The catch: your hand is locked — from then on you discard every tile you draw, unless it wins.',
          'If you win, a hidden indicator is turned over: the ura dora, a bonus only for riichi.',
        ],
      },
      {
        kind: 'play',
        say: 'Discard the lonely South wind.',
        spot: kind('2z'),
        expect: (a, v) => (isDiscardOf(a, v, [kind('2z'), kind('5z')]) ? true : 'Discard the lonely South wind.'),
        ideal: (v) => discardOf(v, kind('2z')),
      },
      {
        kind: 'play',
        say: 'The 8 of bamboo makes you tenpai, waiting on a 7 — but your hand has no yaku. Press Riichi, then discard the white dragon.',
        spot: kind('5z'),
        expect: (a, v) =>
          a.type === 'discard' && a.riichi && isDiscardOf(a, v, [kind('5z')])
            ? true
            : a.type === 'discard' && !a.riichi
              ? 'Press Riichi first, then discard the white dragon.'
              : 'Discard the white dragon with riichi.',
        ideal: (v) => discardOf(v, kind('5z'), true),
      },
      {
        kind: 'play',
        say: 'In riichi you throw every tile you draw. Discard the West wind you drew.',
        spot: kind('3z'),
        expect: () => true,
        ideal: (v) => discardOf(v, kind('3z')),
      },
      {
        kind: 'play',
        say: 'Mika threw a 7 of bamboo: your winning tile. Ron!',
        spot: kind('7s'),
        expect: must('ron', 'That’s your winning tile: press Ron.'),
        ideal: (v) => legal(v, 'ron'),
      },
      {
        kind: 'card',
        title: 'Riichi and ura dora',
        body: [
          'Riichi made the win possible, and the ura dora — the tile under the indicator, an 8 of bamboo — turned your pair of 9s into bonus tiles.',
          'Winning before your next discard after riichi adds another bonus: ippatsu.',
        ],
      },
    ],
    deal: {
      hands: ['123m 789p 111s 6s 99s 5z'],
      draws: '2z 1p 9m 4z 8s 4z 1p 9m 3z 7s',
      dora: '3z',
      ura: '8s',
    },
  },

  // ---------------------------------------------------------------- 7
  {
    id: 'dora',
    title: 'Dora',
    blurb: 'Bonus tiles',
    beats: [
      {
        kind: 'card',
        title: 'The dora indicator',
        body: [
          'At the start of each hand one tile is turned face up on the centre plate: the dora indicator. The dora is the next tile after it.',
          'After 9 comes 1. Winds go East → South → West → North → East; dragons white → green → red → white.',
        ],
        tiles: ['3m 4m', '9p 1p', '4z 1z', '7z 5z'],
      },
      {
        kind: 'card',
        title: 'What dora are worth',
        body: [
          'Each dora in a winning hand adds one han (points). But dora are not a yaku: a hand of dora still needs a yaku to win.',
          'In most games each suit also has a red 5, which counts as a dora. A kan turns over another indicator.',
        ],
      },
      {
        kind: 'quiz',
        q: 'The indicator is this tile. Which is the dora?',
        tilesShown: ['6s'],
        options: ['5s', '7s', '6s'],
        tiles: true,
        answer: 1,
        why: 'The dora is the tile after the indicator: 6 → 7.',
      },
      {
        kind: 'quiz',
        q: 'And now?',
        tilesShown: ['2z'],
        options: ['1z', '3z', '2z'],
        tiles: true,
        answer: 1,
        why: 'South is followed by West.',
      },
      {
        kind: 'quiz',
        q: 'Last one.',
        tilesShown: ['7z'],
        options: ['5z', '6z', '1z'],
        tiles: true,
        answer: 0,
        why: 'The dragons go round: white → green → red → white.',
      },
    ],
  },

  // ---------------------------------------------------------------- 8
  {
    id: 'furiten',
    title: 'Furiten',
    blurb: 'When you can’t ron',
    beats: [
      {
        kind: 'card',
        title: 'Furiten',
        body: [
          'If any tile you’re waiting on is in your own discards, you can’t win by ron — on any of your waits. That’s furiten.',
          'Letting a winning tile go by also stops you from ronning until your next turn — and, after riichi, for the rest of the hand.',
          'A win by tsumo is always allowed.',
        ],
      },
      {
        kind: 'play',
        say: 'Discard the lonely South wind.',
        spot: kind('2z'),
        expect: (a, v) => (isDiscardOf(a, v, [kind('2z'), kind('6z')]) ? true : 'Discard the lonely South wind.'),
        ideal: (v) => discardOf(v, kind('2z')),
      },
      {
        kind: 'play',
        say: 'Tenpai again, waiting on a 7 of bamboo. Press Riichi and discard the green dragon.',
        spot: kind('6z'),
        expect: (a, v) =>
          a.type === 'discard' && a.riichi && isDiscardOf(a, v, [kind('6z')]) ? true : 'Press Riichi, then discard the green dragon.',
        ideal: (v) => discardOf(v, kind('6z'), true),
      },
      {
        kind: 'play',
        say: 'Mika threw a 7 of bamboo — your winning tile. This time, press Pass, to see what furiten does.',
        spot: kind('7s'),
        expect: (a) => (a.type === 'pass' ? true : 'Just this once, let it go: press Pass.'),
        ideal: () => ({ type: 'pass', seat: 0 }),
      },
      {
        kind: 'watch',
        say: 'You let a winning tile go after riichi: you’re furiten for the rest of the hand. See the 振 seal by your waits.',
        when: () => true,
      },
      {
        kind: 'watch',
        say: 'Ken threw a 7 of bamboo too — and no Ron button. Furiten. But you can still win by tsumo.',
        spot: kind('7s'),
        when: (_v, evs) => evs.some((e) => e.type === 'discard' && e.seat === 2 && e.tile.kind === kind('7s')),
      },
      {
        kind: 'play',
        say: 'You drew another 7 of bamboo. Tsumo!',
        spot: kind('7s'),
        expect: must('tsumo', 'Furiten never stops a tsumo: press Tsumo.'),
        ideal: (v) => legal(v, 'tsumo'),
      },
      {
        kind: 'card',
        title: 'Check your discards',
        body: [
          'The most common furiten: you choose a wait you already threw. Before you settle on a wait, look at your own discards.',
        ],
      },
    ],
    deal: {
      hands: ['456m 234p 111s 6s 99s 6z'],
      draws: '2z 1p 9m 4z 8s 7s 7s 1p 7s',
      dora: '3z',
    },
  },

  // ---------------------------------------------------------------- 9
  {
    id: 'defense',
    title: 'Playing safe',
    blurb: 'When someone declares riichi',
    beats: [
      {
        kind: 'card',
        title: 'Someone declared riichi',
        body: [
          'A player in riichi is one tile from winning, and any tile you throw might be the one. If your own hand is far from winning, play safe.',
          'A tile in their own discards is completely safe: they’d be furiten on it. So is a tile someone else threw after their riichi, if they didn’t win on it.',
        ],
      },
      {
        kind: 'play',
        say: 'Discard the lonely North wind.',
        spot: kind('4z'),
        expect: (a, v) => (isDiscardOf(a, v, [kind('4z')]) ? true : 'Discard the North wind.'),
        ideal: (v) => discardOf(v, kind('4z')),
      },
      {
        kind: 'play',
        say: 'Discard the 9 of characters.',
        spot: kind('9m'),
        expect: (a, v) => (isDiscardOf(a, v, [kind('9m')]) ? true : 'Discard the 9 of characters.'),
        ideal: (v) => discardOf(v, kind('9m')),
      },
      {
        kind: 'watch',
        say: 'Aya declared riichi! Look at her discards, on your left: those tiles can’t win for her.',
        when: (v) => v.seats[3]!.riichi,
      },
      {
        kind: 'play',
        say: 'Your turn. Throw a tile Aya has discarded: it’s safe.',
        spot: kind('9s'),
        expect: (a, v) => (isDiscardOf(a, v, safeFromAya(v)) ? true : 'Aya hasn’t thrown that one — it could be her winning tile. Pick a tile from her discards.'),
        ideal: (v) => discardOf(v, kind('9s')),
      },
      {
        kind: 'play',
        say: 'Again: which of your tiles is safe against Aya? Her discards, or a tile someone threw after her riichi that she didn’t win on.',
        expect: (a, v) => (isDiscardOf(a, v, safeFromAya(v)) ? true : 'Not that one. Look at Aya’s discards, and at what the others threw after her riichi.'),
        ideal: (v) => discardOf(v, kind('3z')),
      },
      {
        kind: 'card',
        title: 'Safe first, then the rest',
        body: [
          'No safe tile? Honours that others have already thrown, and 1s and 9s, are usually less risky than middle tiles.',
          'The coach in the practice game points out riichi when it happens.',
        ],
      },
    ],
    deal: {
      hands: ['258m 369p 147s 9s 3z 4z 9m', undefined, undefined, '234m 567m 345p 678p 1s'],
      draws: '4z 1p 5z 2s 9m 6z 1z 9s 8m 2m 3z 3z 7m',
      riichi: { seat: 3, on: 2 },
      dora: '7z',
    },
  },

  // ---------------------------------------------------------------- 10
  {
    id: 'game',
    title: 'A whole game',
    blurb: 'Rounds, dealers and points',
    beats: [
      {
        kind: 'card',
        title: 'Rounds and the dealer',
        body: [
          'A game is a series of hands. Every player deals in turn; the dealer is East. A full game has an East round and a South round; a short one, East only.',
          'The dealer scores half as much again, and keeps the deal when they win — or are tenpai when the wall runs out.',
        ],
      },
      {
        kind: 'card',
        title: 'Points',
        body: [
          'Everyone starts with 25,000 points. A win is counted in han (from yaku and dora) and fu (from the hand’s shape); the app does the counting.',
          'Roughly: 1 han is 1,000 points; 5 han is a mangan, 8,000; 6–7 han 12,000; 8–10 han 16,000; 13 han or a special hand, a yakuman, 32,000.',
        ],
      },
      {
        kind: 'card',
        title: 'When nobody wins',
        body: [
          'If the wall runs out, players who are tenpai receive 3,000 points in total from those who aren’t.',
          'Each repeated hand adds a 300-point bonus (honba), and riichi deposits go to the next winner.',
        ],
      },
      {
        kind: 'card',
        title: 'Hands that stop early',
        body: [
          'Now and then a hand is called off before anyone wins — an abortive draw. Nobody pays, and the hand is dealt again.',
          'It happens when a first hand holds nine different end tiles and honors (that player may press Abort), when all four players throw the same wind first, or when all four declare riichi.',
        ],
      },
      {
        kind: 'card',
        title: 'The end',
        body: [
          'After the last hand, places decide a bonus: the winner gains, last place loses. The final card sums it up in thousands, bonus included: a +49.3 is a big win, a −20 a rough game.',
          'That’s the game. Next, a quick hands-on tour of this app’s own shortcuts — then a practice game, with the coach along. Playing with friends? Turn on Learning table in the lobby: everyone gets tile labels and a Hint.',
        ],
      },
    ],
  },

  // ---------------------------------------------------------------- the app
  // The tour plays each tool rather than describing it. Your draws: 9m, 1s, 1s;
  // the others throw 9p (Pass), 6z (your armed pon) and 3s (your ron).
  {
    id: 'app',
    title: 'Using the app',
    blurb: 'Light tiles, premoves, groups, reacts',
    app: true,
    beats: [
      {
        kind: 'card',
        title: 'The table, hands-on',
        body: [
          'A short hand to try what this app adds to the game. Each step waits for you to do it.',
          'Already know mahjong? This is the one lesson to take.',
        ],
      },
      {
        kind: 'try',
        say: 'Tap one of your 9s of circles: every copy you can see lights up — the dora indicator too. Handy to count what’s left.',
        done: (ui) => ui.lit === kind('9p'),
      },
      {
        kind: 'try',
        say: 'Your hand, your order: drag a tile sideways to move it.',
        done: (ui) => ui.ordered,
      },
      {
        kind: 'try',
        say: 'Now tap ↕ sort, by the speaker, to put it back in order.',
        done: (ui) => !ui.ordered,
      },
      {
        kind: 'play',
        say: 'To discard, double-tap a tile or drag it up onto the table. Throw the North wind.',
        spot: kind('4z'),
        expect: (a, v) => (isDiscardOf(a, v, [kind('4z')]) ? true : 'Keep that one for now: throw the lit North wind.'),
        ideal: (v) => discardOf(v, kind('4z')),
        after: 'The others play in turn.',
      },
      {
        kind: 'play',
        say: 'Mika threw a 9 of circles. A call shows as the very set you’d make, by your hand; in a real game a bar shows your time. You don’t need it: tap Pass.',
        spot: kind('9p'),
        expect: must('pass', 'Not this time: tap Pass.'),
        ideal: (v) => legal(v, 'pass'),
      },
      {
        kind: 'try',
        say: 'You can queue your next discard while the others play: double-tap the lit 9 of characters now.',
        spot: kind('9m'),
        done: (ui, v) => queuedOnly(ui, v, kind('9m')),
      },
      {
        kind: 'watch',
        say: 'Your turn came and the queued 9 went out by itself. You drew a 1 of bamboo.',
        when: (_v, evs) => evs.some((e) => e.type === 'discard' && e.seat === 0),
      },
      {
        kind: 'try',
        say: 'Queue the 1 of bamboo too.',
        spot: kind('1s'),
        done: (ui, v) => queuedOnly(ui, v, kind('1s')),
      },
      {
        kind: 'play',
        say: 'You drew another 1 of bamboo: a pair with the tile you queued. A draw that makes something with a queued tile cancels it — you decide. Throw one 1 of bamboo.',
        spot: kind('1s'),
        expect: (a, v) => (isDiscardOf(a, v, [kind('1s')]) ? true : 'Throw one of the 1s of bamboo.'),
        ideal: (v) => discardOf(v, kind('1s')),
      },
      {
        kind: 'try',
        say: 'Groups: hold one of your green dragons until it lifts, then tap the other.',
        spot: kind('6z'),
        done: (ui, v) => greenGroup(ui, v) != null,
      },
      {
        kind: 'try',
        say: 'They’re a group now. Tap an empty spot on the table to close it.',
        done: (ui, v) => (greenGroup(ui, v) == null ? 'The group came apart: hold a green dragon and tap the other again.' : !ui.editing),
      },
      {
        kind: 'try',
        say: 'Grouped tiles are kept. Try to throw a green dragon: double-tap it, or drag it up.',
        spot: kind('6z'),
        done: (ui, v) => (greenGroup(ui, v) == null ? 'The group came apart: hold a green dragon and tap the other again.' : ui.refused > 0),
      },
      {
        kind: 'try',
        say: 'It won’t go. The tag under the group shows the tile that completes it, how many are left and your odds of drawing one. 碰 means it can pon: tap 碰 to arm it.',
        done: (ui, v) => (greenGroup(ui, v) == null ? 'The group came apart: hold a green dragon and tap the other again.' : ui.groups.some((g) => g.armed)),
      },
      {
        kind: 'watch',
        say: 'Mika threw a green dragon, and your armed group called pon at once.',
        when: (_v, evs) => evs.some((e) => e.type === 'call' && e.seat === 0),
      },
      {
        kind: 'play',
        say: 'Now discard the 1 of bamboo.',
        spot: kind('1s'),
        expect: (a, v) => (isDiscardOf(a, v, [kind('1s')]) ? true : 'Keep your sets: throw the lit 1 of bamboo.'),
        ideal: (v) => discardOf(v, kind('1s')),
      },
      {
        kind: 'try',
        say: 'You’re tenpai: the slip by your hand shows your waits and how many are left. Tell the table: flick up on the mat for heart eyes. Right laughs, down is shocked, left is angry; hold for all four.',
        done: (ui) => ui.reacts > 0,
      },
      {
        kind: 'play',
        say: 'Ken threw a 3 of bamboo: your winning tile. Press Ron.',
        spot: kind('3s'),
        expect: must('ron', 'That’s your winning tile: press Ron.'),
        ideal: (v) => legal(v, 'ron'),
      },
      {
        kind: 'card',
        title: 'The result card',
        body: [
          'It stays until you tap Next. Flick on it to react: your stamp lands by your name.',
          'After the last hand: your place, every hand of the game, a replay, and the game’s log.',
        ],
      },
      {
        kind: 'card',
        title: 'Your clock',
        body: [
          'Each decision has a few free seconds, then dips into a bank for the hand; the bar by each name shows it running.',
          'Run out too often, or lose your connection, and a bot plays your seat until you tap I’m back. Reloading drops you straight back into your seat.',
        ],
      },
    ],
    deal: {
      hands: ['234m 678p 45s 99p 66z 4z'],
      draws: '9m 9p 1z 2z 1s 3z 1z 2z 1s 6z 3z 3s',
      dora: '9p',
    },
  },
  // ---------------------------------------------------------------- the chips
  // Seven pairs never calls: the pass chip's own hand. Mika throws 4m (you
  // pass), Ken 9s and Aya 1m (the chip passes), you draw 2z (the auto chip
  // throws it), Mika throws 5z (the win chip rons it).
  {
    id: 'chips',
    title: 'The chips',
    blurb: 'Let the app pass, discard and win for you',
    app: true,
    beats: [
      {
        kind: 'card',
        title: 'Seven pairs',
        body: [
          'One hand breaks the four-sets rule: seven different pairs. It’s a yaku on its own, and it must stay closed — any call ruins it.',
          'You have six pairs and a white dragon. Every pair is a pon someone can offer you, again and again. Here the chips earn their place.',
        ],
        tiles: ['11m 44m 77p', '22s 55s 99s', '5z'],
      },
      {
        kind: 'play',
        say: 'Throw the West wind you drew: you’re tenpai, waiting on a second white dragon.',
        spot: kind('3z'),
        expect: (a, v) => (isDiscardOf(a, v, [kind('3z')]) ? true : 'Keep your pairs: throw the lit West wind.'),
        ideal: (v) => discardOf(v, kind('3z')),
      },
      {
        kind: 'play',
        say: 'Mika threw a 4 of characters: Pon is offered. A call would break seven pairs. Tap Pass.',
        spot: kind('4m'),
        expect: must('pass', 'A call would break seven pairs: tap Pass.'),
        ideal: (v) => legal(v, 'pass'),
      },
      {
        kind: 'try',
        say: 'There’ll be more of those. Turn on pass, by your hand: offers to call are passed without asking.',
        done: (ui) => ui.auto.passCalls,
      },
      {
        kind: 'watch',
        say: 'Ken threw a 9 of bamboo and Aya a 1 of characters — both pon offers, both passed for you. (Pass never lets a win go.)',
        when: (v) => v.sub !== 'claim' && v.seats[3]!.discards.some((d) => d.kind === kind('1m')),
      },
      {
        kind: 'try',
        say: 'You drew a South wind: no use to you, and nothing you draw will be until the white dragon. Turn on auto: your draws are thrown for you.',
        done: (ui) => ui.auto.tsumogiri,
      },
      {
        kind: 'watch',
        say: 'Thrown at once.',
        when: (_v, evs) => evs.some((e) => e.type === 'discard' && e.seat === 0),
      },
      {
        kind: 'try',
        say: 'Last: turn on win. It declares your win the moment it comes — ron or tsumo.',
        done: (ui) => ui.auto.win,
      },
      {
        // the win chip takes the ron when it comes; the hand's end closes the table
        kind: 'watch',
        say: '',
        when: () => false,
      },
      {
        kind: 'card',
        title: 'Chips off',
        body: [
          'The chips switch off after each hand, so nothing plays itself into the next one.',
          'Sound is off to start: the speaker by your hand turns it on.',
          'On a keyboard: ←/→ and Enter to discard, T tsumo, R riichi (or ron), Esc to pass — and ? shows every key.',
        ],
      },
    ],
    deal: {
      hands: ['11m 44m 77p 22s 55s 99s 5z'],
      draws: '3z 4m 9s 1m 2z 5z',
      dora: '4z',
    },
  },
];

/** tiles that can't win for Aya (seat 3) in riichi: her discards, and what others threw after her riichi */
function safeFromAya(v: PlayerView): number[] {
  const aya = v.seats[3]!.discards;
  const out = new Set(aya.map((d) => d.kind));
  const at = aya.findIndex((d) => d.riichi);
  // with no calls, everyone discards once a go-around, you first: a seat's
  // discards past index `at` came after her riichi, and she let them pass
  if (at >= 0) for (const s of [0, 1, 2]) v.seats[s]!.discards.slice(at + 1).forEach((d) => out.add(d.kind));
  return [...out];
}
