# Riichi Mahjong

Clean, fast online multiplayer riichi mahjong — play with friends over an invite link.
See [`SPEC.md`](./SPEC.md) for the full design and ruleset.

## Status

| Milestone | State |
|---|---|
| **1. Engine core + corpus harness** | ✅ done |
| **2. Vertical slice (networked game loop)** | ✅ done — plays full games over WebSockets |
| **3. Reconnect + persistence** | ✅ reconnect-by-token + file snapshot (survives restart) |
| **4. Lobby + invite links + rule toggles** | ✅ lobby, invite links, host rule-picker |
| **5. Claim timer + rich auto-actions** | ✅ server claim-timer auto-pass + client auto-win/pass/kiri + queued discard |
| **6. Clean Svelte UI (SVG tiles, pond, score breakdown)** | ✅ done (v1; iterating via screenshot reviews) |
| **7. Deploy (Dockerfile + Fly)** | ✅ config done |

## Layout (npm workspaces)

```
engine/   pure, framework-free game logic: tiles, wall, shanten, agari, scoring, state machine
shared/   wire protocol (ClientMsg/ServerMsg, PlayerView) shared by server + client
corpus/   mjai log parser + replay harness that validates the scorer against real logs
server/   authoritative Node WebSocket server + table manager; serves the client
client/   Svelte + Vite UI: SVG tiles, table board, hand bar, lobby
tools/    screenshot.mjs — headless-chromium harness for adversarial UI/UX review
```

## Develop

```bash
npm install
npm test            # all unit + integration tests (engine, corpus, server e2e)
npm run typecheck   # strict tsc over engine/corpus/server
npm run corpus      # verify the scorer against the bundled fixtures

npm run dev:server  # game server on :8787 (tsx watch)
npm run dev:client  # Vite dev server (proxies /ws to :8787); open the printed URL

npm run build:client && npm start   # production: server serves the built client

node tools/screenshot.mjs .shots    # capture UI screenshots (mobile/tablet, light/dark, ?demo)
```

Open the client, pick a name, share the `#<table>` link with three friends — the
game starts when four are in. Try `/?demo` for a static demo of the table UI.

## Deploy

```bash
fly launch --no-deploy   # once, to create the app
fly deploy               # build the image and ship
```

Single container: builds the client, serves it + the game WebSocket from one Node
process. One warm machine keeps paused (in-memory) games alive.

**Deploy-readiness is verified** (short of `fly deploy` itself, which needs a Fly
account): the exact container entrypoint (`node --import tsx server/src/index.ts`
serving `client/dist`) has been smoke-tested with a real headless browser —
`node tools/verify-prod.mjs` loads the *served* client, joins a table over
WebSocket and renders the lobby with zero console errors — and
`node tools/verify-prod-game.mjs` runs four live WebSocket clients through a full
game to completion with conserved scores. Both pass. The `npm ci` + `npm run
build:client` build steps are likewise verified. The one remaining command is
yours: `fly deploy` (it builds remotely, so no local Docker is needed).

## Corpus: validating the scorer against real games

The scorer is hand-written (per the design decision). It is validated two ways:

1. **Direct golden tests** — 23 curated hand→score cases in `engine/src/score.test.ts`
   covering common yaku, every major yakuman (incl. the special-wait double
   yakuman), fu corners, the Tenhou kiriage-off mangan cap, and dora/aka.
2. **Autoplay conservation** — the engine tests play thousands of full games;
   every win routes through the scorer and points must conserve to 100000, so a
   mis-score surfaces as a broken invariant.

For cross-validation against an external authority, point the harness at any
**mjai** (JSON-lines) game logs:

```bash
npm run corpus -- corpus/data              # a directory of .mjai.jsonl
npm run corpus -- corpus/data --max 30     # show up to 30 mismatch details
```

The harness replays each game, reconstructs the full hand state at every win, runs
the engine scorer, and compares **fu/han** (when the log provides them) and the
**point transfer** against the logged result — reporting an agreement percentage
and the first mismatches so scorer gaps surface immediately.

> **On the dataset:** the previously-referenced `NikkeTryHard/tenhou-to-mjai`
> pre-built release is no longer published (the repo is now a Rust converter, with
> no bundled logs), so real Houou logs must be produced by running that converter
> over Tenhou `.mjlog` files you obtain yourself (respect Tenhou's ToS; single-
> threaded). The bundled `corpus/fixtures/` prove the pipeline end-to-end meanwhile.

**Licensing:** only derived test fixtures are committed; raw logs stay local
(`corpus/data/` is gitignored) and are never redistributed. Attribute the dataset
(CC BY 4.0) if you publish derived fixtures. Not legal advice.

## Engine quick tour

```ts
import { Wall, shanten, scoreHand, parseHand, kindOf } from '@mahjong/engine';

const wall = Wall.build('game-seed');   // deterministic, reproducible
const { hands } = wall.deal();          // 4 hands of 13

shanten(parseHand('123m 456m 789m 12p 11s').counts); // 0 (tenpai)

scoreHand({ /* concealed, melds, winTile, winds, dora, flags … */ });
```
