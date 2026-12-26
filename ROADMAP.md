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

## Next — from the 2026-12-03 reviews
Four reviews (streamer, serious player vs Mahjong Soul/Tenhou, total beginner,
coach quality) plus a code/test reliability review. Verdicts: a serious pick for
friend games and the best beginner onboarding around; not streamer-ready; can't
compete broadly yet (no competitive layer, weak bots); coach advice ≈ Tenhou 1-kyu.

**Priority (owner): satisfying wins, by win type; yakuman must feel special.**
Today riichi and every win share one 1.7 s torn-paper cut-in; a yakuman only
adds a gold 役満 stamp on the card.

### Stream
- Streamer mode: invite link blurred (copy button), table Locked once the game
  starts (a viewer with the link took a bot's seat mid-game and won).
- Spectator view: read-only `?watch`, four hands open on a 1–2 hand delay.
- 720p legibility: result-card text, the cut-in's "off X" line (≥24 px), hub
  names that fit Twitch handles; a wide layout with bigger ponds (45% of a
  1920 frame is empty).
- Keep the game record client-side at game end; replay with all hands open.

### Competing with the incumbents
- Identity + saved games + a rating (opt-in passkey / magic link); everything
  competitive builds on it.
- Stronger bots: let Mortal fill a seat through the existing mjai host path.
  Today's bot: always riichi (never dama), no placement/oorasu sense, defence
  reads only the riichi player's own pond, calls only for yakuhai/tanyao.
- Durability: a Fly volume + the existing Store so games survive deploys.
- Sanma; Mahjong Soul ruleset options later.
- Small phones: pond tiles ~15 px at 360×640 — let them grow or hold-to-zoom.
- Post-game: link the mjai log to mjai-reviewer / Mortal review.

### Beginners
- From the course back to the friend's table: "Play with friends" opens a new
  table; pass the invite's table id and say "Back to <friend>'s table". The
  last card's "turn on Learning table" is host-only: "ask the host to…".
- Coach ✗ contradicting its own plan ("throw the loners" → throw a lone North
  → "✗ Faster, but cheaper…"): no value verdicts while the plan is the early
  one; name the yaku the value comes from.
- English captions under 栄和 / 碰 / 吃 (the coach says "press Ron/Pon").
- Terms before they're taught: han/fu + dora on lesson 2's card, pinfu in
  lesson 4, ura dora before the dora lesson; coach chips in English first
  ("Red dragons", "Half flush") with the Japanese as subtitle.
- Show, don't tell: lessons 1, 7 and 10 are cards (10 = five text cards) —
  make 10 a scripted exhaustive draw with honba.
- App tour after the practice game, not before. Lesson 10 promises a Hint
  button that no longer exists. Labels on at normal tables once the course
  was taken on this device. The fold ✗ that repeats turn after turn should
  point at the safe tile.

### Coach (≈ 1-kyu; level with the bot on points)
- Riichi/dama decision: never riichi a dead wait (it does, 0 left); dama a
  yaku-backed mangan+, bad waits late, oorasu when any win will do; the
  riichi reason says "gives your closed hand a yaku" even when it has one.
- Scores and placement: oorasu calls (it pons haku in 4th needing a mangan),
  deal-in cost by dealer and estimated value (flat 6000 today).
- Value from the real scorer (tanyao, pinfu, fu count), one yaku-legal
  shanten throughout (it can steer into a yakuless open hand).
- "Careful" as a cost, not a veto on every call (it refuses a chun pon that
  gives yaku + speed).
- One source for the short reason, "why?" and the verdict (they disagree);
  "few tiles are left" printed at 55 tiles; dealer "cheap hand: push" wording.
- The reviewer's 10 positions as regression tests.

### Bugs found
- "RONOFF MIKA" in the win cut-in (fixed 2026-12-03).
- Any seated player's "Play again" deletes the finished game's log/replay for
  everyone (fixed 2026-12-26: it waits for everyone).
- The mjai export doesn't record the rules (length, red fives).
- No "reconnecting…" notice when the socket dies (no client heartbeat).
- "1 000" wraps on the Riichi yaku card.

### Reliability (code/test review, 2026-12-03)
1. **Game-breaking — client UI freezes for good:** `auto.ts` `react()` sends
   on a CONNECTING socket during a reconnect → `InvalidStateError` thrown in a
   store subscriber → Svelte's global subscriber queue stalls and no store
   updates again until reload. Guard every send on `readyState === OPEN`,
   try/catch `react()`.
2. **Game-breaking — everyone away, bots finish and the table is deleted:**
   with no human connected, bots take the seats after 60 s, play the game out,
   and the sweep drops it. Don't drive bots / clocks / away timers while no
   human is connected; resume on rejoin.
3. Restore marks a gone player present again (`away` reset): ~35 s of clock.
   (Same on rematch: fixed 2026-12-26.)
4. Dead socket never detected client-side (no ping, no visibilitychange): no
   "reconnecting…", taps lost; premove `lastKey` swallows the retry after
   reconnect. Client ping/pong + reconnect on visibility/online; clear
   `lastKey` on `joined`.
5. No caps on sockets/tables/message rate (1000 sockets → 1000 tables of bots);
   a refused join still creates a table.
6. One exception in a table's timer step freezes that table (no per-step
   try/catch in `afterChange`/`doAdvance`).
7. Actions carry no decision id: a late Pass can land on the next window (and
   forfeit a ron).
8. Snapshots drop clock preset, coach, lock, bans, session, history.
9. Fly is retired: the site is static (GitHub Pages) and tables run in the host's browser over WebRTC. See DEPLOY.md.
Test gaps: claim-timeout tests exercise `autoPassClaims`, which production
never calls (production goes through the seat clock); client store safety
when send throws; all-humans-gone; rematch with an absent seat; fault
injection; `log.test` flaky with an unpinned random seed.
