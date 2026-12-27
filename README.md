# Riichi

Online riichi mahjong for four, played in the browser over an invite link — no
accounts, no matchmaking. Tenhou rules, a mobile-first table, an "ink & paper"
look, and an engine you can use on its own.

**Play:** open the site, pick a name, share the link (or fill seats with bots).

MIT licensed. Tile art is CC0 (FluffyStuff); fonts are OFL. The tile reader was trained
on the photo sets credited in [tools/vision](tools/vision/README.md).

---

## What's in it

**Score a hand of real tiles** (`/?scan`, linked from the name screen): photograph a
won hand with the dora in one frame and the hand in the other, and two small neural
nets find each tile, name it (red fives too) and see which way it lies: a sideways
tile marks a call or the winning tile, two face down a closed kan. Fix anything
misread (add, remove, rotate, turn over, move, change), say how it was won, and the
engine scores it. It runs in the browser on a 0.5 MB model and 7 KB of WebAssembly;
the photo never leaves the device. How it was trained and how well it reads:
[tools/vision](tools/vision/README.md).

**Keep the score of a real table** (`/?physical`, linked from the name screen): the
phone lies in the middle and each side of the screen faces its player, with their wind
and score. Tap a name for tsumo, ron from someone, chombo or nagashi mangan; tap the
place in front of it to lay a riichi stick. A win is scored by scanning the hand (the
table already knows the seat, round, riichi and tsumo) or by han and fu; double and
triple rons too. Winds, honba and sticks follow. Any earlier round can be corrected,
added or deleted, and everything after it is worked out again. The game is kept on
the device. A chombo pays a reversed mangan and the hand is replayed. Riichi and wins get
the online game's cut-ins, turned to face their player, then point sticks slide across to
whoever is paid.

**Install it:** the site is an installable app and opens without a connection: the real
table, photo scoring, the lessons, Players and (on the serverless build) a game against
bots all work offline. Online, each load takes the latest version.

**Players** (`/?players`, linked from the name screen): Elo, places, head-to-heads and
graphs for the people you usually play with, from every finished game this device saw,
online or at a real table. A player is their name; bots and unnamed seats aren't rated.
Everyone starts at 1500 and each pair at the table counts as a match (four even players:
+20, +7, −7, −20). Ratings are worked out from the games each time, so correcting or
deleting one corrects them all. Nothing leaves the browser, so two devices that saw
different games show different ratings.

**Learn to play** (`/?learn`, linked from the name screen): ten short lessons for
someone who has never played — tiles, a winning hand, discards, yaku, calls, riichi,
dora, furiten, playing safe, a whole game — each a fixed deal on the real table
with a coach, then a practice game against bots with the coach's panel. Tiles are
labelled throughout. Runs
entirely in the browser; progress is kept on the device. **Using the app**
(`/?learn=app`, "Tour the app" on the name screen, for players who know the game):
one hand that waits for you to try each of the app's own tools — lighting tiles,
sorting, quick discards, a premove (and a draw cancelling one), a group that
refuses a discard and pons by itself, a react — then **The chips** on a
seven-pairs hand: pass declines the pons, auto throws your draw, win takes the ron.

**At the table**
- Tap a tile to see every visible copy; hold to group tiles; drag to the mat, or
  double-tap, to discard. A full keyboard for desktop (**?** shows the card): every
  tile has a key on the number row (` 1 … 0 - = ⌫, by position, so any layout; the
  caps show under the tiles) — the key picks it, Shift+key throws it, Alt+key then
  more tile keys groups them (G groups the picked tile, where Alt+digit switches
  tabs); ←/→ and ↑/Enter, D throws the drawn tile, T/R/K tsumo, riichi, kan; on a call 1–9,
  P/C/K, R ron, Esc pass; Shift+arrows react; W/A chips, S sort, M sound, L labels,
  Enter for Next.
- **Tile labels** (per device; lobby or L; always on in the course): a small 1–9 / E S W N in
  each tile's corner, for players still learning the characters, and their audience.
- **Clock**: normal (5 s + 20 s bank), relaxed (3×), or **off** — no clock on screen,
  but a decision left 90 s is played safe and a result moves on after 2 min, so one idle
  seat can't freeze the table (a dropped player still gets a bot after a minute). Queue discards ahead of
  your turn (premoves) — the draw cancels any it would make a set with.
- A claim window shows only to the players who can call; everyone else just waits.
- Calls offered as the actual melds (碰 / 吃 / 槓 / 栄和), with the called tile framed,
  in a slip docked on the tray: it covers only the foot of your own pond, never the
  other ponds or the centre.
- Reacts: flick on the mat to stamp love (heart eyes), laugh, shocked or angry by your name
  (up / right / down / left), or hold for the ring. Four hand-drawn ink stamps, no
  chat. Rate-limited, and held back during a claim window so they can't hint at
  who may call. Works on the result card too, where stamps land by each name.
  Bots react too, rarely (under one stamp a game on average), to what everyone can
  see: a big win, a deal-in, a yakuman, now and then someone's stamp.
- Ponds you can read: tsumogiri tiles veiled, the newest discard framed.
- While you're tenpai: your waits with live counts, and a 振 seal when furiten.
- Turn clock (5 s free per decision + 20 s bank per hand, a relaxed 3× for
  teaching, or off); a seat that keeps timing out or drops is played by a bot until its
  player taps *I'm back*. Reloading drops you straight back into your seat.
- *Play again* starts once everyone still connected has pressed it (the standings show who's
  ready), keeps the table and seats and shows a running session total; your own
  record (games, average place, win and deal-in rates, best hand) is kept on your device.
- A seat goes back only to the browser that held it (reload, reconnect), never to a
  name: a viewer typing the streamer's name gets "Name taken". A friend arriving late
  can take over a bot's seat — unless the host **locks** the table (lobby, or the menu
  on a player's name plate in a game, which can also hand that player's seat to a bot).
  A removed player is barred by token and, behind the proxy, by address. Names are
  cleaned (look-alikes folded; bidi, zero-width and zalgo marks stripped) and unique
  at a table. A second tab takes the seat; the first says so and stays quiet.
- **Learning table** (lobby): tile labels, the relaxed clock, and the coach (as in the
  practice game). The coach's panel shows the **strategy**: a posture (Push, Careful,
  Fold, weighed on closeness, the hand's worth, dealer and the wall) and a route (the
  yaku the hand goes for: flushes, seven pairs, toitoi, the straights, chanta/junchan,
  little three dragons, value honors, tanyao, riichi), steady within a hand, each
  change announced with its reason. **+ Tactics** adds the move in one line, led by
  the route and by points, not only speed: each discard is weighed on the chance to win
  times what the hand is then worth, so it keeps dora and yaku when that pays (why? for
  the long reason; tap another tile for why not that one), and it groups your hand
  into the sets and partial sets it reads (a reading, not a lock: edit one and it's
  yours). After
  each move a ✗ when it went against the plan (✓ on the moments that matter), tallied
  on the result card. A route's yaku, and each yaku on the win card, opens a card
  with an example hand, the sets that make the yaku lit and the rest greyed. Tapping its 師 seal cycles: the seal alone, Strategy, Strategy + Tactics (H too), per
  device.
- On stream: the newest discard framed in vermilion, the player to act outlined, and a
  win played on the table (和了, winner, who dealt in) before its card.
- **Replay** any finished game in the app: move by move or hand by hand, from
  every player's side (←/→, ↑/↓ on a keyboard).
- Results that explain themselves: yaku with han, hand + honba + riichi sticks,
  ura dora, every seat's change, tenpai hands on a draw, the whole game hand by
  hand at the end, and the game log as **mjai** (for Mortal, mjai-reviewer, viewers).
- Sound (synthesized, off by default), haptics, reduced-motion support, light and
  dark themes, phones from 320 px wide; on a desktop or landscape tablet the mat fills
  the height and the hand lies in one row.

**Bots** (`engine/src/bot.ts`) see only a player's view: tile efficiency by
shanten + live-tile ukeire, riichi on a live wait, calls only toward a yaku, and
folding to genbutsu / suji / kabe against riichi. ~0.4 ms per decision.

**Speed** (one core, Node): ~45 000 engine moves/s with random legal play, ~4 bot
hanchan/s, ~0.5 M shanten/s (random hands).

**Tables** (`server/src/game.ts`) run in the host's browser, over WebRTC, or in one Node
process, over WebSockets: the same code. Every frame is shape-checked, every
action matched against the engine's legal list; heartbeat, seat recovery by token,
lobby seat release, host kick (and hand-to-bot mid-game), table lock, idle-table eviction, a "table closed" notice and
same-link rejoin across deploys, build-id reload for stale clients.

## Rules (Tenhou)

4 players, East–South (or East only), 25 000 start / 30 000 return, uma 20/10,
red fives (0–2 per suit), open tanyao (toggle), busting on, no kiriage mangan.

Implemented and tested (`engine/src/game/rules.test.ts`, `engine/src/game/flow.test.ts`
on scripted walls, `engine/src/score.test.ts`). The scorer also matched the Python
`mahjong` package (Tenhou options) on 150 000 random and rare-yakuman hands.
- every yaku and yakuman, fu, limits, kazoe; separate yakuman add up, special waits
  count once (Tenhou; `doubleYakuman` rule to double them);
  seven-pairs yakuman (tsuuiisou, tenhou/chiihou)
- tenhou/chiihou only on a seat's first uninterrupted draw; haitei/houtei (not on a
  kan draw); rinshan; chankan — and kokushi robbing a closed kan
- riichi (≥1000 points, ≥4 tiles left, karaten is noten), double riichi, ippatsu,
  ura dora; ankan in riichi only for the drawn 4th tile when waits are unchanged
- furiten: permanent, temporary and riichi — a winning tile let go counts even when
  ron wasn't possible (no yaku), as on Tenhou
- kuikae; no calls on the last discard; no kan straight after a call
- double ron (sticks and honba to the winner nearest the discarder), triple-ron
  abort, four-wind, four-riichi, four-kan and nine-terminal aborts
- exhaustive draw: tenpai/noten payments, nagashi mangan
- pao for big three dragons / big four winds (tsumo: liable pays; ron: split)
- end of match: West-round extension as sudden death to 30 000 (ends at West 4),
  agari-yame and tenpai-yame only for an outright-first dealer (seat tiebreak)

## Layout

```
engine/   pure game logic: tiles, wall (seeded), shanten, agari, scoring, the
          state machine (legalActions / apply / publicView / replay), bot, mjai export
shared/   wire protocol shared by server and client
server/   tables, turn clock, bots, validation (game.ts, also run by a hosting browser);
          index.ts wraps it for Node + ws, with static hosting
client/   Svelte 4 + Vite
corpus/   mjai parser + an independent replayer that re-scores every win in a log
tools/    browser test harnesses, benchmarks, simulations
```

A game is `(seed, rules, actions)`: the wall comes from the seed (SHA-256 into
xoshiro128**, exactly uniform shuffle), so replaying the action log rebuilds the
exact game. Saves, restarts and log export all use this. `apply()` accepts only
moves `legalActions()` offers, and `GameEngine.replay()` checks every logged move
the same way (`{ lenient: true }` only for a server's own already-checked saves).

## Engine use

```ts
import { GameEngine, chooseBotAction, toMjaiLog, shanten, parseHand } from '@mahjong/engine';

const eng = GameEngine.newGame('my-seed', { length: 'hanchan', aka: 1 });
const view = eng.publicView(0);           // what seat 0 may see
const move = chooseBotAction(view)!;      // or any entry of view.legal
eng.apply(move);

shanten(parseHand('123m456m789m12p11s').counts); // 0
```

Any mjai bot (Mortal, …) can take a seat: `npx tsx tools/mjai-host.ts -- <bot command>`
runs it over stdio against three built-in bots (`mjaiRecorder`, `mjaiForSeat`,
`mjaiToAction`). `tools/mjai-tsumogiri-bot.mjs` is a minimal example bot.

`node tools/pack-engine.mjs` builds the engine as a standalone npm package in
`engine/dist` (ESM + type declarations, zero dependencies). `GameEngine.withWalls()`
plays recorded walls (`Wall.fromScript`) instead of seeded ones.

## Develop

```bash
npm install
npm run dev:server        # :8787
npm run dev:client        # Vite, proxies /ws
npm run build:client && npm start
```

### Tests

```bash
npm test                  # unit + integration: engine, rules, scoring, bot, server
                          # (hardening, clock, Next, log), client logic, mjai round trip
npm run typecheck         # tsc for engine/corpus/server + svelte-check for the client
npm run corpus            # re-score the bundled mjai fixtures
npm run test:engine-sim   # 400 full simulated games: no throws, no deadlocks
npm run test:ui           # a real game in a headless browser
npm run test:layout       # measures the ponds (rows of 6, symmetry, sizes)
npm run test:discard      # real-pointer drag discards
npm run test:away         # turn clock and bot takeover in the browser
npm run test:p2p          # two browsers over WebRTC, one hosting, from a static folder
npm run test:quick        # double-tap and keyboard discards, reload-rejoin
npm run test:restart      # SIGTERM -> "table closed" -> same-link rejoin
npm run test:replay       # the replay viewer on a finished game
npm run test:course       # the course: cards, quiz, a lesson to its win, practice + the coach
npm run test:react        # flick / hold reacts between two players; edge swipes and drags send none
npm run test:keys         # the keyboard: per-tile keys, groups, calls, a no-clock table
npm run test:lock         # table lock, hand a seat to a bot, name rules, two tabs, a learning table
npm run test:coach-sim    # following the coach: no worse than the bot, wins worth more; steady plans; every route
```

Benchmarks: `npx tsx tools/bench-bots.ts 40 all-smart` (bot strength and speed),
`npx tsx tools/bench-input.mjs` (tap/drag latency at 4x CPU throttle; `BROWSER=firefox`).

### Validated against real games

`npm run corpus -- path/to/logs` checks mjai logs two ways:
- it rebuilds each hand's state on its own (`corpus/src/replay.ts`, separate from the
  engine's state machine) and re-scores every win with the engine's scorer; these
  logs carry point changes only, so this checks points, not yaku, han or fu;
- with `--engine` (the default for `npm run corpus`), it replays every game move
  by move through the engine. Walls are rebuilt from the log, every move is
  checked against `legalActions()`, and the starting scores, riichi sticks,
  kan-dora timing and each hand's point changes are compared.

Rules are inferred per log: red fives from `aka_flag` or the tiles; length is
replayed as a hanchan. Override with `--aka N`, `--tonpuu` or `--hanchan`.
Logs in libriichi style are handled: no winning tile on `hora`, no reason on
`ryukyoku`, no `tsumogiri` flags.

**Results on real Tenhou Houou-room games** (from
[tenhou-houou-mjai](https://huggingface.co/datasets/nikketryhard/tenhou-houou-mjai)):

| | games | hands replayed identically | matches ending as logged | wins, points agree |
|---|---|---|---|---|
| 2026 shard (all) | 12,188 | 129,179 / 129,179 | 12,188 / 12,188 | 109,592 / 109,592 |
| 2025 shard (random 20,000) | 20,000 | 211,451 / 211,451 | 20,000 / 20,000 | 179,765 / 179,765 |

"Replayed identically" means:
- every logged move was legal for the engine;
- the same tiles were drawn;
- kan dora turned over at the same moment;
- every hand ended with the same point changes.

Yaku, han and fu are checked separately, against the Python
[`mahjong`](https://pypi.org/project/mahjong/) package with Tenhou settings:
`tools/oracle/`. All 60,000 generated hands (weighted toward yakuman, kans and rare
yaku) agree.

**Not covered by real games:** in the 2026 shard (12,188 games), a few rules never
or barely came up:
- pao, with its split and tsumo paths (one case, which didn't exercise either);
- the four-riichi abort and kokushi robbing a closed kan (no cases);
- the four-kan abort (about four cases).

These rest on scripted-wall tests (`engine/src/game/flow.test.ts`, `rules.test.ts`).
The logs also can't show that the engine offers no move Tenhou would refuse, only that
every move Tenhou allowed is legal here. Random play with the rules checked
(`npm run test:engine-sim`) is the evidence on that side.

The real logs turned up rules the engine had wrong, all fixed now:
- the special-wait yakuman count once on Tenhou, not double;
- a wait whose four tiles sit in your own kan still counts as tenpai;
- an open kan's dora is logged just before the kan-caller's discard;
- triple-ron and nine-terminal draws come without a reason;
- truncated logs exist, so a log ending in East doesn't make a game East-only.

The re-scorer had its own bugs, also fixed: each kan shortens the live wall,
chankan, a red five added to a kan, chiihou.

The logs are third-party records from Tenhou.net, so they are neither bundled
nor redistributed here (and tenhou.net must not be scraped). Download a shard
yourself and point the tool at it.

## Deploy

GitHub Pages serves the site; each table runs in its host's browser and friends connect
to it directly. How that works, what it can't do, and how to run a server instead:
[DEPLOY.md](DEPLOY.md).
