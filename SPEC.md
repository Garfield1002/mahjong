# Riichi Mahjong — Build Spec (v1)

Online multiplayer riichi mahjong for playing with friends via an invite link.
Last updated: 2026-11-29.

## Priorities (in order)
1. **Correctness** — tournament-grade scoring; a wrong score is unacceptable.
2. **Snappy & fast** — instant UI, pre-programmable actions, no wasted waiting.
3. **Fast to build** — lean v1, defer everything non-essential.
4. **Cheap on phones & to host** — tiny bundle, light rendering, ~free hosting.

## Resolved decisions
| Area | Decision |
|---|---|
| Ruleset | Full tournament-grade, **Tenhou standard** |
| Players | **4 humans only**, no bots |
| Game length | **Hanchan default** (East+South), host can pick East-only |
| Scoring engine | **Hand-written**, validated against **Tenhou game logs** |
| Entry | Host creates table → **share link** → joiner types name; persistent browser token; no accounts |
| Rule toggles | Common set: length, red fives, kuitan, starting points, uma; rest fixed to Tenhou standard |
| Turn timer | **Off by default**, host can enable |
| Claim window | **Short claim timer** + auto-pass, with **pre-programmed actions** |
| Auto-actions | **Rich (Tenhou-style)**: queued discard, auto-win, auto-no-call, tsumogiri, skip-calls |
| Disconnect | **Pause indefinitely** + reconnect by token + host "abandon table" escape hatch |
| Persistence | **In-memory game + SQLite snapshot** per committed action |
| Rendering | **SVG tiles, Svelte client**, flat/minimal, light+dark, your seat at bottom |
| Hosting | Single Node app on **Fly.io** (serves client + WebSocket), ~free at friend scale |
| v1 scope | Core game + **discard pond/log** + **end-of-hand score breakdown**. No animations, sound, chat, spectators, replays. |

## Architecture
TypeScript monorepo, one deployable:

```
/engine     Pure, framework-free game logic (no I/O). The crown jewels.
/server     Node authoritative game host: rooms, WebSocket, SQLite snapshots. Serves client.
/client     Svelte app: SVG table, reconnect, auto-action UI.
/shared     Types + wire protocol shared by server & client.
/corpus     Tenhou log parser + golden test generator for /engine.
```

- **Authoritative server.** Clients send *intents*; the server validates against engine rules and broadcasts resulting *events*. Clients never compute hidden state (wall, others' hands). This is both anti-cheat and the single source of truth.
- **Event-sourced game.** A game is a seed + an ordered list of committed actions. State = fold(actions). Snapshot = (seed, actions) to SQLite after each commit → reconnect and restart recovery for free.
- **Transport.** Plain WebSocket, JSON messages (turn-based = tiny bandwidth). Per-player views: each client gets only what it's allowed to see.

## Engine (the hard part)
Pure functions, zero dependencies, exhaustively tested.
- Tile model (34 types + red fives), wall/dead-wall/dora indicators, hand + melds.
- **Shanten** calculator (standard + chiitoitsu + kokushi).
- **Win detection** + hand decomposition (all valid parsings).
- **Yaku detection** — full Tenhou yaku list incl. yakuman & stacking.
- **Scoring** — fu + han → points, with honba, riichi sticks, tsumo/ron splits, dealer repeat, kiriage if enabled.
- **Legal-action generator** — for a given state + seat, what can this player do (discard set, riichi eligibility, chi/pon/kan/ron, furiten rules).

### Test corpus (correctness guarantee)
- **Source:** the `NikkeTryHard/tenhou-to-mjai` release dataset — Houou-room games, 2009–2025, **CC BY 4.0**, already converted to **mjai** JSON-lines format (easier than raw mjlog XML). Do **not** scrape tenhou.net directly (single-thread rate limit, archived/broken scrapers, murky ToS).
- Parse mjai `hora` events → extract every agari with its known yaku / fu / han / point deltas.
- Generate golden tests: engine must reproduce the logged result for each. The logs are the arbiter — they empirically settle every convention (incl. kiriage), so no scoring rule is a guess.
- Add a hand-curated edge-case set (chiitoitsu fu=25, kan-dora timing, rare yaku stacks, double ron, furiten, pao).
- **Licensing:** we derive only test fixtures from the dataset and never redistribute raw logs; attribute the dataset (CC BY 4.0) in the repo. Not legal advice.
- CI gate: engine green before anything ships.
- **First engine milestone:** prove the mjai parser + scorer agree on a sample year of Houou logs.

## Realtime flow
1. On a discard, server computes which seats have a legal call and tells each.
2. **Claim window** opens (short timer). Seats with no legal call are auto-passed instantly. Players act or the pre-programmed choice fires.
3. Highest priority wins: **ron > pon/kan > chi**. **Double ron is allowed** (Tenhou standard — *not* head bump). **Triple ron is an abortive draw** + dealer renchan. Riichi sticks + honba go to the ron winner nearest the discarder in turn order.
4. **Pre-programmed actions:** players can queue their next discard during others' turns and set per-turn toggles (auto-win, auto-no-call, auto-draw-&-discard, skip-my-calls). Committed instantly when their turn/claim arrives → games fly.

## Identity, lobby, reconnect
- No accounts. On first join, client gets a persistent token (localStorage) = your seat identity.
- Host creates table (picks rules) → gets a share link → others open it, enter a display name, take a seat. Auto-start at 4.
- **Reconnect:** reopen the link / reload → token re-claims your seat, server replays current view. Game was paused meanwhile.
- **Abandon:** host can end a stuck table so one dead phone can't brick it forever.

## Milestones
1. **Engine core + corpus harness** — tiles, wall, shanten, win detection; Tenhou-log parser proving scorer agreement on a sample. *(correctness spine)*
2. **Vertical slice** — 4 humans play one full hanchan over WebSocket end-to-end (draw→discard→calls→riichi→win→score→next hand→placement) with throwaway UI. *(proves the loop)*
3. **Reconnect + snapshot** — SQLite persistence, pause/resume, token re-claim.
4. **Lobby + invite links + rule toggles.**
5. **Claim window + rich auto-actions.**
6. **Clean Svelte UI** — SVG tiles, discard pond/log, score breakdown, light/dark, mobile layout.
7. **Deploy to Fly.io.**

## Deferred (post-v1)
Bots, sanma, turn timer auto-discard, animations, sound, chat/emotes, spectators, replays, accounts, stats/history, full rule configurability.

## Resolved questions
- **Log source + licensing:** `NikkeTryHard/tenhou-to-mjai` CC BY 4.0 Houou dataset (mjai format), test fixtures only, attributed. See Test corpus above.
- **Kiriage mangan:** OFF (Tenhou standard). **Multiple ron:** double ron allowed, triple ron = abortive draw (not head bump). Full ruleset below.

## Still open (non-blocking)
- Reconnect UX copy and the pause indicator for waiting players.
- Sanma specifics (deferred ruleset; only if/when we add it).

## Appendix: Tenhou standard ruleset (engine reference)
Canonical settings the engine implements. Source: riichi.wiki/Tenhou.net_rules, confirmed against logs during corpus work.

**Scoring & points**
- Start 25000, return (target) 30000, uma **+20/+10/−10/−20**, oka to 1st. No end-game rounding (removed 2022).
- **Kiriage mangan: OFF** (4han30fu / 3han60fu stay as-is).
- Rinshan tsumo +2 fu. Double-wind pair = 4 fu. Chiitoitsu = 25 fu fixed.
- Ties broken by seat order from East-1 (earlier dealership wins). Leftover riichi sticks → 1st at game end.

**Yaku & hand**
- Kuitan (open tanyao): **table toggle**. Atozuke: allowed. Keishiki (form) tenpai: allowed. Min 1 han (no ryanhan shibari).
- Furiten-riichi allowed; passing a winning tile locks furiten until your next draw (same-turn furiten on the following tile too).
- Optional yaku NOT used: paarenchan, renhou, sanrenkou, iisou sanjun, shiisanputa, etc.

**Dora**
- Aka: **1 red 5 per suit** (toggle). Kan-dora + kan-ura: on.
- Ankan → new indicator flips **immediately**. Minkan/kakan → flips **after the next discard** (just before the rinshan draw). Chankan on a 2nd consecutive kakan awards no ippatsu.

**Calls & kans**
- No kuikae (swap-calling). No sending-kan after riichi that changes waits (送り槓, banned 2007). Last discard (haitei) cannot be called.

**Ron**
- **Double ron allowed**; sticks + honba → winner nearest the discarder in turn order. Triple ron → abortive draw + renchan. Selective ron (選択ロン) not allowed.

**Draws & abortive draws** (all → renchan)
- Nine terminals (first draw, no calls), four riichi, three ron, four kans by different players (四槓散了), four same-wind discards in a row.

**End conditions**
- **Tobi** (score < 0) ends the game; exactly 0 does not. Sudden death once someone reaches 30000 (sticks excluded), unless dealer renchan is in progress.
- East-only → stops after South round; hanchan → stops after West round. Last-dealer **agari-yame** + **tenpai-yame** (dealer in 1st stops automatically).

**Special hands**
- **Nagashi mangan:** on (no called discards; replaces tenpai payments; dealer tenpai = renchan).
- **Pao (sekinin barai):** daisangen & daisuushii only (incl. combined yakuman). Tsumo → liable player pays all; ron → liable pays half; deposits/honba on liable player. **No suukantsu pao** (removed 2007).

**Riichi**
- Needs ≥1000 points and ≥4 tiles left in wall. A ronned riichi-declaration tile creates no deposit.
