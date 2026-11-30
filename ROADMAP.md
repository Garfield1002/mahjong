# Roadmap: from friends' game to something we can hand out

Decided 2026-11-30 after four adversarial reviews (code, polish, launch
readiness, engine-as-reference) and a grill session. Audience for the next
month or two: **friends, then their friends** (links get forwarded).

**Done means:** every finding gets a regression test that reproduces it first,
then passes; after each phase a fresh adversarial reviewer re-runs the original
reproductions (plus real-game screenshots for UI); gates pass before every
deploy (`npx vitest run`, `test:ui`, `test:layout`, `test:discard`).

Already done: client tap/drag lag (holo animated by repainting) — fixed, see
`tools/bench-input.mjs`.

## Phase 1 — Harden the server
- Never crash on input: shape-check every message, try/catch around `handle`,
  `uncaughtException` logger as a backstop.
- Accept only legal actions: deep-match against `legalActions(seat)` (engine
  currently accepts unoffered ron/pon, ankan in riichi, …).
- Limits: `maxPayload` ~16 KB, name ≤16 chars and a string, table id
  `^[a-z0-9]{6,16}$`, rules validated (keys + ranges), one seat per socket.
- Heartbeat: server ping/pong closes dead sockets (sleeping phones).
- Lobby: seats disconnected >30 s before start are freed; host can remove a
  player (× on the seat row). "Table is full / game in progress" is explicit.
- Tables expire: finished or idle tables are evicted.
- Persistence: **accept loss on deploy** (Fly disk resets). Save code stays,
  only active when `DATA_DIR` is set; fix its bugs (timed-out claims not in the
  action log; bots/timers not re-armed after load). Atomic writes.
- Restart notice: on SIGTERM tell clients "table closed by an update"; the same
  link reopens a fresh lobby remembering names/seats; host restarts in one tap.
  Client clears a stale view instead of freezing.
- Version handshake: build id in `joined`; mismatched client reloads.
- Phones in landscape: ink "rotate your phone" overlay (glyph, no sentence).
- Lobby fits 320 px wide.

## Phase 2 — Absent players
- Turn clock **5 s + 20 s bank per hand** (Mahjong Soul style). Only shown once
  in the bank: thin vermilion bar on the hub seat. Timeout → discard the drawn
  tile / pass the call.
- 3 timeouts in a row, or 60 s disconnected → a bot plays the seat; the player
  sees an "I'm back" chip (tray height unchanged) and takes it back instantly.
- Result screen auto-advances after 30 s even with humans present.

## Phase 3 — Wrong scores + speed
- Tenhou/chiihou only on the first uninterrupted draw (not turn 2).
- Tsuuiisou via chiitoitsu is yakuman.
- No haitei on a rinshan draw from the last tile.
- Furiten/win check ordering (isAgari first, early exits): ~29× faster apply,
  ~34× faster replay. Faster shanten via lookup tables (bots 10–20× cheaper).

## Phase 4 — Polish
- Result breakdown: ±points row per seat; "+300 honba · +2000 sticks" under the
  total; ura dora shown; Dora / Aka / Ura on separate lines; draws show tenpai
  hands and noten payments. (Winning tile stays in its sorted spot.)
- Waits + furiten: when tenpai, an ivory slip floating over the mat's
  bottom-left edge with wait tiles and live counts, plus a 振 seal if furiten.
- Sound, synthesized with Web Audio (no files): discard clack, call/riichi
  strikes, ron sting, your-turn tick; mute toggle remembered per device.

## Phase 5 — Full Tenhou rules (one rule per commit, each with tests)
No calls on the haitei discard; no kan right after a call; ankan in riichi when
the wait is unchanged; kokushi chankan on ankan; karaten = noten; nagashi
mangan; pao; West round + sudden death; tenpai-yame; agari-yame tiebreak.
Lobby stays minimal (length, red fives, open tanyao); other rules are engine
config with Tenhou defaults (double ron yes, triple ron abort, tobi on).

Validation: targeted rule tests now; real-log replay once a dataset is provided
(never scrape tenhou.net).

## Open-source basics
LICENSE (MIT), mjai log export (also the backbone for log validation later),
faster shanten tables. npm packaging only after the rules are validated.
