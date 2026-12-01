# riichi-mahjong-engine

A complete four-player riichi mahjong engine with Tenhou rules, written in
TypeScript with no dependencies. It runs in Node and in the browser.

It is the engine behind the Riichi web game. It covers:

- the full game state machine: legal moves, claims, kans, furiten, aborts and
  the end of the match;
- hand scoring: every yaku, fu and limit;
- shanten;
- a rule-based bot;
- mjai log export and import.

MIT licensed.

```ts
import { GameEngine, chooseBotAction } from 'riichi-mahjong-engine';

const eng = GameEngine.newGame('any seed', { length: 'hanchan', aka: 1 });
while (eng.getState().phase !== 'game_end') {
  const s = eng.getState();
  if (s.phase === 'hand_end') { eng.apply({ type: 'advance' }); continue; }
  const seat = s.hand.sub === 'claim' ? eng.pendingClaimants()[0]! : s.hand.turn;
  const view = eng.publicView(seat);      // what that seat may see
  eng.apply(chooseBotAction(view)!);      // or any entry of view.legal
}
console.log(eng.getState().standings);
```

## The game

- **`GameEngine.newGame(seed, rules?)`** starts a game. The seed fixes every
  wall: SHA-256 seeds xoshiro128**, and an exactly uniform Fisher–Yates shuffle
  deals from it. So a game is fully described by `(seed, rules, actions)`.
- **`legalActions(seat)`** lists every move that seat may make now: discards
  (with or without riichi), tsumo, ron, pon, chi, the three kinds of kan,
  nine-terminals, pass, and `advance` after a hand. It also covers the red-five
  choice on calls: `{ type: 'pon', red: true }` is offered only when you hold
  both a red and a plain five.
- **`apply(action)`** accepts only moves that `legalActions` offers and returns
  the events it caused: draws, discards, calls, riichi, dora, the end of a hand,
  the end of the game.
- **`publicView(seat)`** is what one seat is allowed to see. A claim window shows as
  `sub: 'claim'` only to a seat that may call; the others see `'wait'`. It is a copy, so it
  is safe to send to a client. It includes the legal moves and, when a win
  you'd expect isn't offered, `blockedWin` with the reason (no yaku, or
  furiten).
- **`GameEngine.replay(seed, rules, actions)`** rebuilds a game and checks every
  move.
- **`GameEngine.withWalls(rules, wallFor)`** plays on scripted walls
  (`Wall.fromScript({ hands, draws, rinshan, dora, ura })`). Use it for tests
  and for replaying recorded games.

Rules (`RuleConfig`): red fives (0–2 per suit), open tanyao, start and return
points, uma, East-only or East–South, busting. The play itself follows Tenhou:

- double ron, with the sticks going to the winner nearest the discarder;
- the four abortive draws (triple ron, four winds, four riichi, four kans) and
  the nine-terminals abort;
- every kind of furiten, including a win let go for lack of yaku;
- kuikae;
- kan dora timing (closed kan at once, open kans after the discard);
- chankan, including kokushi robbing a closed kan;
- pao;
- nagashi mangan;
- agari-yame and tenpai-yame;
- the West-round extension.

## Hands

```ts
import { scoreHand, shanten, isTenpai, parseHand } from 'riichi-mahjong-engine';

shanten(parseHand('123m456m789m12p11s').counts);  // 0 (tenpai)
const r = scoreHand({ concealed, melds: [], winTile, winType: 'ron',
  roundWind: 27, seatWind: 28, doraIndicators: [5], riichi: true });
r.han; r.fu; r.points; r.yaku;   // [{ name: 'Riichi', han: 1 }, ...]
```

Tiles are kinds 0–33: 1–9m, 1–9p, 1–9s, then E S W N, haku, hatsu, chun. Hands
are length-34 count arrays.

`shanten()` counts shape only. A hand whose only wait is a tile it already holds four
of shows 0 there. `isTenpai()` checks that a winning tile can actually exist, and
the game logic uses it. Scoring is checked against the Python `mahjong` package
(`tools/oracle/` in the repo: 60,000 hands, all agreeing).

## Logs

- **`toMjaiLog(seed, rules, actions, names?)`** writes a game as mjai events.
  Mortal and mjai-reviewer read them.
- **`replayThroughEngine(events)`** replays any full mjai log through the
  engine, one move at a time:
  - each hand's wall is rebuilt from the log;
  - every move is checked against `legalActions`;
  - starting scores, riichi sticks and kan-dora timing are checked;
  - each hand's point changes are compared with the log's.
- **`inferRules(events)`** guesses a log's red-five count and length.

## Seating an mjai bot

To let Mortal, or any other bot that speaks mjai, play a seat:

- **`mjaiRecorder(engine)`** turns a live game into mjai events, one move at a
  time.
- **`mjaiForSeat(events, seat)`** gives the stream that seat's bot is allowed
  to see. Other players' starting hands and draws become `"?"`.
- **`mjaiToAction(reply, view)`** turns the bot's answer into an engine action,
  checked against the legal moves. It returns `'reach'` for the first half of a
  riichi.
- **`actionToMjai(action, view)`** goes the other way.

The repo's `tools/mjai-host.ts` runs a bot process over stdio against three
built-in bots:

```
npx tsx tools/mjai-host.ts -- <bot command>
```

## Bot

`chooseBotAction(view)` sees only that seat's view. It plays for tile
efficiency (shanten, then live tiles that improve the hand), declares riichi on
a live wait, and calls only toward a yaku. Against riichi it folds to genbutsu,
suji and kabe. A decision takes about 0.4 ms.

## Speed

On one Node core:

- about 45 000 engine moves per second with random legal play;
- about 0.5 M shanten calls per second on random hands;
- about 4 full bot hanchan per second.
