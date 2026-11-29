# Riichi Mahjong

Clean, fast online multiplayer riichi mahjong — play with friends over an invite link.
See [`SPEC.md`](./SPEC.md) for the full design and ruleset.

## Status

| Milestone | State |
|---|---|
| **1. Engine core + corpus harness** | ✅ done |
| 2. Vertical slice (networked game loop) | ⏳ next |
| 3. Reconnect + SQLite persistence | — |
| 4. Lobby + invite links + rule toggles | — |
| 5. Claim window + rich auto-actions | — |
| 6. Clean Svelte UI (SVG tiles, pond, score breakdown) | — |
| 7. Deploy to Fly.io | — |

## Layout (npm workspaces)

```
engine/   pure, framework-free game logic: tiles, wall, shanten, agari, scoring
corpus/   mjai log parser + replay harness that validates the scorer against real logs
```

## Develop

```bash
npm install
npm test          # all unit tests (engine + corpus)
npm run typecheck # strict tsc over both packages
npm run corpus    # verify the scorer against the bundled fixtures
```

## Corpus: validating the scorer against real games

The scorer is hand-written (per the design decision) and validated against real
Tenhou Houou-room games. Golden source:

> **[`NikkeTryHard/tenhou-to-mjai`](https://github.com/NikkeTryHard/tenhou-to-mjai/releases)** — Houou room, 2009–2025, **CC BY 4.0**, mjai (JSON-lines) format.

```bash
# download + extract a year of logs into corpus/data/ (gitignored), then:
npm run corpus -- corpus/data              # a directory of .mjai.jsonl
npm run corpus -- corpus/data --max 30     # show up to 30 mismatch details
```

The harness replays each game, reconstructs the full hand state at every win, runs
the engine scorer, and compares **fu/han** (when the log provides them) and the
**point transfer** against the logged result — reporting an agreement percentage
and the first mismatches so scorer gaps surface immediately.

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
