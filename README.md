# Riichi

Online riichi mahjong for four, played in the browser over an invite link — no
accounts, no matchmaking. Tenhou rules, a mobile-first table, an "ink & paper"
look, and an engine you can use on its own.

**Play:** open the site, pick a name, share the link (or fill seats with bots).

MIT licensed. Tile art is CC0 (FluffyStuff); fonts are OFL.

---

## What's in it

**At the table**
- Tap a tile to see every visible copy; hold to group tiles; drag to the mat, or
  double-tap, to discard; or ←/→ and Enter on a keyboard. Queue discards ahead of
  your turn (premoves) — the draw cancels any it would make a set with.
- Calls offered as the actual melds (碰 / 吃 / 槓 / 栄和), with the called tile framed,
  in a slip docked on the tray: it covers only the foot of your own pond, never the
  other ponds or the centre.
- Ponds you can read: tsumogiri tiles veiled, the newest discard marked.
- While you're tenpai: your waits with live counts, and a 振 seal when furiten.
- Turn clock (5 s free per decision + 20 s bank per hand, or a relaxed 3× for
  teaching); a seat that keeps timing out or drops is played by a bot until its
  player taps *I'm back*. Reloading drops you straight back into your seat.
- *Play again* keeps the table and seats and shows a running session total.
- Lost your phone mid-game? Open the link anywhere with the same name and take your
  seat back from the bot; a friend arriving late can take over a bot's seat.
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

**Server** — one Node process, authoritative. Every frame is shape-checked, every
action matched against the engine's legal list; heartbeat, seat recovery by token,
lobby seat release, host kick, idle-table eviction, a "table closed" notice and
same-link rejoin across deploys, build-id reload for stale clients.

## Rules (Tenhou)

4 players, East–South (or East only), 25 000 start / 30 000 return, uma 20/10,
red fives (0–2 per suit), open tanyao (toggle), busting on, no kiriage mangan.

Implemented and tested (`engine/src/game/rules.test.ts`, `engine/src/game/flow.test.ts`
on scripted walls, `engine/src/score.test.ts`). The scorer also matched the Python
`mahjong` package (Tenhou options) on 150 000 random and rare-yakuman hands.
- every yaku and yakuman, fu, limits, kazoe; double yakuman for the special waits;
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
server/   Node + ws: tables, turn clock, bots, validation, static hosting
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
npm run test:quick        # double-tap and keyboard discards, reload-rejoin
npm run test:restart      # SIGTERM -> "table closed" -> same-link rejoin
npm run test:replay       # the replay viewer on a finished game
```

Benchmarks: `npx tsx tools/bench-bots.ts 40 all-smart` (bot strength and speed),
`npx tsx tools/bench-input.mjs` (tap/drag latency at 4x CPU throttle; `BROWSER=firefox`).

### Validating against real games

`npm run corpus -- path/to/logs` replays any directory of mjai logs and compares
han, fu and points for every win. Add `--engine` to also replay every game move by
move through the game engine — walls rebuilt from the log, every move checked
against `legalActions()`, starting scores, riichi sticks and the timing of every kan
dora checked, every hand's point changes compared. Rules (red fives, East-only) are
inferred from each log; override with `--aka N`, `--tonpuu`, `--hanchan`. Logs
without `tsumogiri` flags or abort reasons (libriichi style) are handled. Real
Tenhou logs are not bundled (and must not be scraped); convert ones you obtain
yourself with an mjai converter. Every game
this project exports round-trips through both checks
(`corpus/src/export.test.ts`): in testing, 30 bot games — 258 wins, 332 hands —
agreed 100%.

## Deploy

`fly deploy` (see `fly.toml`, `DEPLOY.md`). One container serves the client and the
WebSocket. Games live in memory; set `DATA_DIR` to persist snapshots where the disk
survives restarts. Tunables via env: `CLOCK_BASE_MS`, `CLOCK_BANK_MS`, `AWAY_AFTER`,
`AWAY_DISCONNECT_MS`, `RESULT_MS`, `BOT_MIN_MS`.
