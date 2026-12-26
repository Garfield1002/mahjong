<script lang="ts">
  import { BASE } from '../lib/base';
  import Pond from './Pond.svelte';
  import MeldRow from './MeldRow.svelte';
  import HandBar from './HandBar.svelte';
  import Tile from './Tile.svelte';
  import { windName, doraFromIndicator, yakuEnglish } from '../lib/tiles';
  import { uiScale, yakuCard, coachTally } from '../lib/ui';
  import { YAKU_CARDS } from '../lib/course/yakuCards';
  import { discardArmed } from '../lib/hand';
  import { spotKind } from '../lib/groups';
  import { doraKinds } from '../lib/tiles';
  import { waitsOf } from '../lib/waits';
  import type { PlayerView, Action } from '@mahjong/shared';
  import Seal from './Seal.svelte';
  import MatArt from './MatArt.svelte';
  import SeatClock from './SeatClock.svelte';
  import Reacts from './Reacts.svelte';
  import KeyHelp from './KeyHelp.svelte';
  import { keyHelp } from '../lib/ui';
  import { clocks, away, gameId, history, lobby, fetchRecord, errorMsg } from '../lib/net';
  import { stats, summary } from '../lib/stats';
  import { keyOf, ratings } from '../lib/players';
  import ScoreGraph from './ScoreGraph.svelte';
  import { shake, haptic, countUp, showCutin, handName, tierOf, CUTIN_MS, YAKUMAN_KANJI } from '../lib/fx';
  import { play } from '../lib/sound';
  import { fly } from 'svelte/transition';
  import { backOut } from 'svelte/easing';

  export let view: PlayerView;
  // every Tile on screen reads this to give the current dora its holo sheen
  $: doraKinds.set(new Set(view.doraIndicators.map(doraFromIndicator)));
  export let onAct: (a: Action) => void = () => {};
  export let onNext: () => void = () => {};
  export let onNewGame: () => void = () => location.reload();
  /** step through the finished game (offered on the final standings) */
  export let onReplay: (() => void) | null = null;
  // Play again waits for everyone connected: who's in, and who we're waiting for
  $: again = review ? [] : ($lobby?.again ?? []);
  $: waitingFor = ($lobby?.players ?? []).filter((p) => !p.bot && p.connected && !again.includes(p.seat)).map((p) => p.name);
  /** reviewing a finished game: no live controls, the `controls` slot instead */
  export let review = false;
  /** the course: coach mode for the hand bar, and a counter it bumps on a refused move */
  export let coach = false;
  /** …and its mahjong lessons: no premoves or auto chips */
  export let simple = false;
  /** show furiten (the course hides it until its lesson) */
  export let furitenMark = true;
  export let refusals = 0;
  /** send a react stamp (flick on the mat); null: no reacts (replays, demos) */
  export let onReact: ((r: number) => boolean) | null = null;
  /** an online table: the host may remove a player (a bot takes the seat) and lock the table */
  export let onKick: ((seat: number) => void) | null = null;
  export let onLock: ((on: boolean) => void) | null = null;

  $: z = (n: number) => Math.round(n * $uiScale);

  // keys for the whole table (the hand's own keys are in HandBar): ? the key
  // card, Shift+arrows react (the flick directions), Enter / Space Next
  const REACT_KEYS: Record<string, number> = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 };
  function tableKey(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.closest?.('input, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '?') return keyHelp.update((v) => !v), e.preventDefault();
    if ($keyHelp && e.key === 'Escape') return keyHelp.set(false), e.preventDefault();
    if (hostMenu != null && e.key === 'Escape') return (hostMenu = null), e.preventDefault();
    if (e.shiftKey && e.key in REACT_KEYS && onReact && !review) return onReact(REACT_KEYS[e.key]!), e.preventDefault();
    if (view.phase === 'hand_end' && !review && (e.key === 'Enter' || e.key === ' ')) return onNext(), e.preventDefault();
  }
  // a big screen: the result card a size up, as far as the height allows (it's ~820 px tall at most)
  let viewH = 800;
  $: cardZoom = $uiScale > 1 ? Math.max(1, Math.min($uiScale * 0.85, (viewH - 60) / 820)) : 1;
  const ROUND_KANJI: Record<number, string> = { 27: '東', 28: '南', 29: '西', 30: '北' };

  // The four play areas are ONE rectangle (--wm long × --hm thick), rotated per
  // seat. Its length is capped by BOTH the board width (top/bottom) and the board
  // height (the sides stood on end must fit between the top & bottom bars), so on
  // a short board the rectangles aren't full width — the height is the limit.
  let boardW = 0;
  let boardH = 0;
  let boardEl: HTMLElement;
  // where the board is on screen, for overlays that float over it (call banners)
  $: if (boardEl && boardH && boardW && typeof document !== 'undefined') {
    const r = boardEl.getBoundingClientRect();
    document.documentElement.style.setProperty('--board-top', `${Math.round(r.top)}px`);
    document.documentElement.style.setProperty('--board-h', `${Math.round(r.height)}px`);
    document.documentElement.style.setProperty('--board-left', `${Math.round(r.left)}px`);
    document.documentElement.style.setProperty('--board-w', `${Math.round(r.width)}px`);
  }
  const HUB_W = 150; // keep in sync with .hub width
  // Discard tile size — smaller than the hand so a full pond fits the frame.
  // On a short board (small phones) the side bars get short: shrink the tiles
  // so a line of 6 discards plus melds still fits instead of being cut off.
  // as big as the board allows, up to 24 px: the largest size whose bars (3 rows
  // thick, a line of 6 + melds long) fit both across and down the board
  // (a big screen — desktop, a stream at 1080p — allows a size more: the mat has room)
  $: PT_CAP = $uiScale > 1 ? 28 : 24;
  // reactive ($:) so a new board size re-runs PT (see the note on seatOf below)
  $: barThick = (pt: number) => Math.max(z(40), Math.min(Math.round(pt * (4 / 3)) * 3 + 14, (boardW - HUB_W - 44) / 2));
  $: fits = (pt: number) =>
    // three rows must fit the bar's thickness (which is capped by the board's width)…
    Math.round(pt * (4 / 3)) * 3 + 14 <= Math.max(z(40), (boardW - HUB_W - 44) / 2) &&
    // …and a line of 6 plus melds its length, across and down
    Math.floor((Math.min(boardW - 28, boardH - 2 * barThick(pt) - z(40)) - 38) / 12) >= pt;
  $: PT = (() => {
    if (!boardH) return z(15);
    for (let pt = z(PT_CAP); pt > 10; pt--) if (fits(pt)) return pt;
    return 10;
  })();
  // Thickness holds 3 rows of discards, but is CAPPED so the two side bars plus
  // the hub always fit the board width — the sides can never reach the centre.
  $: HM = Math.max(z(40), Math.min(Math.round(PT * (4 / 3)) * 3 + 14, (boardW - HUB_W - 44) / 2));
  // Length is capped by board width (top/bottom) and board height (side bars),
  // with margins so the rectangles breathe.
  $: wm = Math.max(Math.min(z(140), boardW - 28), Math.min(boardW - 28, boardH - 2 * HM - z(40)));
  // the table sticks hang under the plate when there's room above your pond;
  // otherwise they move inside it
  // (decided from a nominal 200 px plate, so it can't feed back into the plate's own height)
  $: nominalScale = boardH ? Math.max(0.6, Math.min($uiScale, (boardW - 2 * HM - 24) / HUB_W, (boardH - 2 * HM - 24) / 200)) : 1;
  // (a plate with the late-hand countdown is ~215 px tall unscaled: size for that)
  $: sticksInside = boardH > 0 && (boardH - 220 * nominalScale) / 2 - HM - BAR_INSET < 34;
  // the centre plate scales down to the space left between the four bars, using
  // its real (unscaled) height: with the sticks inside it is taller than 200
  let hubH = 200;
  const BAR_INSET = 18; // a bar's outer edge from the board's edge
  $: hubScale = boardH
    ? Math.max(0.55, Math.min($uiScale, (boardW - 2 * (HM + BAR_INSET) - 8) / HUB_W, (boardH - 2 * (HM + BAR_INSET) - 8) / (hubH || 200)))
    : 1;
  // the waits slip (HandBar) must not cover your pond: lift it into the gap
  // between your bar and the plate when there's room, else tuck it bottom-right
  $: gapBelowHub = (boardH - (hubH || 200) * hubScale) / 2 - (HM + BAR_INSET) - (sticksInside ? 0 : 30);
  $: if (boardH && typeof document !== 'undefined') {
    const st = document.documentElement.style;
    const lift = gapBelowHub >= 40;
    // the slip's bottom edge, from the top of the board
    st.setProperty('--waits-y', `${lift ? boardH - (HM + BAR_INSET) - 6 : boardH - 8}px`);
    // horizontally: the mat's centre, or 8 px in from its right edge
    st.setProperty('--waits-x', lift ? `${boardW / 2}px` : `${boardW - 8}px`);
    st.setProperty('--waits-shift', lift ? '-50%' : '-100%');
  }


  /** why a hand was called off, for players who've never seen it happen */
  const ABORT_WHY: Record<string, string> = {
    'kyuushu kyuuhai': 'Nine different end tiles and honors in a first hand: the player called it off.',
    'four winds': 'All four players threw the same wind first.',
    'four riichi': 'All four players declared riichi.',
    'four kans': 'Four kans made by different players.',
    'triple ron': 'Three players won on the same tile.',
  };

  $: you = view.you;
  $: right = (you + 1) % 4;
  $: top = (you + 2) % 4;
  $: left = (you + 3) % 4;
  // These MUST be reactive ($:), not plain consts: the template calls them with
  // a seat index, and Svelte only tracks the index as a dependency — it can't see
  // that the function body reads `view`. As consts they'd never re-run when a new
  // view arrives, so ponds/plates/turn-highlight would freeze until a reload.
  $: windKind = (seat: number) => 27 + ((seat - view.dealer + 4) % 4);
  // seat wind as a brushed kanji: 東 南 西 北
  $: seatLetter = (seat: number) => ROUND_KANJI[windKind(seat)] ?? '';
  $: isTurn = (seat: number) => view.phase === 'playing' && view.turn === seat;
  $: seatOf = (i: number) => view.seats[i]!; // seats is always length 4

  // the host's menu on another player's plate
  $: host = !!onKick && !review && $lobby?.host === view.you;
  let hostMenu: number | null = null;
  $: menuPlayer = hostMenu == null ? null : $lobby?.players.find((p) => p.seat === hostMenu) ?? null;
  const openHostMenu = (seat: number) => host && (hostMenu = seat);
  const plateKey = (seat: number) => (e: KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && openHostMenu(seat);

  // furiten: the discards that cause it get a red sheen — your own discards of a
  // tile you wait on, and the winning tile you let go by (in whichever pond)
  $: myWaits = view.phase === 'playing' ? waitsOf(view) : null;
  $: furiTiles = ((): Set<number>[] => {
    const out = [0, 1, 2, 3].map(() => new Set<number>());
    if (!myWaits?.furiten || !furitenMark) return out;
    const ks = new Set(myWaits.waits.map((w) => w.kind));
    seatOf(view.you).discards.forEach((d, i) => ks.has(d.kind) && out[view.you]!.add(i));
    if (view.furitenBy) out[view.furitenBy.seat]!.add(view.furitenBy.index);
    return out;
  })();

  // who made the newest discard: the seat whose pond just grew (a new hand,
  // where every pond empties, clears it)
  let pondSizes = [0, 0, 0, 0];
  let latestSeat = -1;
  $: {
    const sizes = view.seats.map((s) => s.discards.length);
    if (sizes.reduce((a, b) => a + b, 0) < pondSizes.reduce((a, b) => a + b, 0)) latestSeat = -1;
    // several ponds can grow in one update (a reconnect, bots in a burst): the
    // newest is the grower nearest behind whose turn it is now
    let best = 99;
    sizes.forEach((n, i) => {
      const back = (view.turn - i + 4) % 4;
      if (n > (pondSizes[i] ?? 0) && back < best) (best = back), (latestSeat = i);
    });
    pondSizes = sizes;
  }

  // Place the winning tile IN its sorted spot among the concealed tiles, so it
  // reads as part of the pair/set it completes instead of floating alone at the
  // end. The inserted tile is flagged `win` so it still gets the gold highlight.
  function winHand(concealed: { kind: number; red?: boolean }[], winTile: { kind: number; red?: boolean }) {
    const tiles = concealed.map((t) => ({ kind: t.kind, red: !!t.red, win: false }));
    const wk = winTile.kind;
    const suited = wk < 27;
    const sameSuit = (k: number) => suited && k < 27 && Math.floor(k / 9) === Math.floor(wk / 9);
    let at = -1;
    // 1) right after a matching tile (completes a pair/triplet)
    for (let i = tiles.length - 1; i >= 0; i--) if (tiles[i]!.kind === wk) { at = i + 1; break; }
    // 2) else right after a lower neighbour in the same suit (completes a run)
    if (at < 0) for (let i = tiles.length - 1; i >= 0; i--) {
      const k = tiles[i]!.kind;
      if (sameSuit(k) && (k === wk - 1 || k === wk - 2)) { at = i + 1; break; }
    }
    // 3) else just sorted into place
    if (at < 0) { at = tiles.findIndex((t) => t.kind > wk); if (at < 0) at = tiles.length; }
    tiles.splice(at, 0, { kind: wk, red: !!winTile.red, win: true });
    return tiles;
  }
  // limit hands get their kanji in a gold seal next to the points
  const LIMIT_KANJI: Record<string, string> = {
    Mangan: '満貫', Haneman: '跳満', Baiman: '倍満', Sanbaiman: '三倍満',
    'Kazoe yakuman': '役満', Yakuman: '役満', 'Double yakuman': '役満', 'Triple yakuman': '役満', 'Quad yakuman': '役満',
  };
  const PLACE_KANJI = ['一', '二', '三', '四'];

  // the end of a game: what it did to each player's Elo, and its scores hand by hand
  $: elo = !review && view.standings && $gameId ? $ratings.change.get($gameId) : undefined;
  let follow: number | null = null;
  $: scores = $history.length > 1 && $history.every((h) => h.scores) ? [Array(4).fill($lobby?.rules.startPoints ?? 25000), ...$history.map((h) => h.scores ?? [])] : null;

  // the moment a hand ends: jolt the table (harder for a win), buzz the phone
  let lastEndKey = '';
  /** a win's cut-in is on: the result card waits for it */
  let winBeat = false;
  $: endKey = view.phase !== 'playing' && view.lastResult ? `${view.roundWind}|${view.kyoku}|${view.honba}|${view.lastResult.deltas.join(',')}` : '';
  $: if (endKey && endKey !== lastEndKey) {
    lastEndKey = endKey;
    const w = view.lastResult?.type === 'win' ? view.lastResult.wins : [];
    // the biggest of the wins sets the size of the moment
    const top = w.reduce<(typeof w)[number] | undefined>((a, x) => (!a || tierOf(x.score.limit, x.score.yakuman) > tierOf(a.score.limit, a.score.yakuman) ? x : a), undefined);
    const tier = top ? tierOf(top.score.limit, top.score.yakuman) : 0;
    if (top && !review) {
      // the win, on the table, before the card: who, ron or tsumo, off whom, how big
      const from = !w[0]!.tsumo ? seatOf(w[0]!.from).name : undefined;
      const yakuman =
        tier === 3
          ? (() => {
              const ys = top.score.yaku.filter((y) => y.yakuman).map((y) => y.name);
              const names = ys.length ? ys : ['Kazoe yakuman'];
              return {
                names,
                kanji: names.map((n) => YAKUMAN_KANJI[n] ?? '役満'),
                tiles: [...top.concealed, { ...top.winTile, win: true }, ...top.melds.flatMap((m) => m.tiles.map((kind) => ({ kind, red: false })))],
              };
            })()
          : undefined;
      showCutin(w.map((x) => seatOf(x.seat).name).join(' & '), w.some((x) => x.seat === view.you), w[0]!.tsumo ? 'tsumo' : 'ron', from, {
        tier,
        names: w.map((x) => seatOf(x.seat).name),
        hand: handName(top.score.limit, top.score.yaku),
        ...(tier === 1 || tier === 2 ? { limit: top.score.limit } : {}),
        ...(yakuman ? { yakuman } : {}),
      });
      winBeat = true;
      setTimeout(() => (winBeat = false), CUTIN_MS[tier]);
    }
    if (top && !view.standings) {
      setTimeout(shake, 230); // as the seal lands
      haptic([0, 230, 80, 60, 120]);
      setTimeout(() => play(tier === 3 ? 'yakuman' : tier ? 'limit' : 'win'), tier === 3 ? 60 : 200);
    }
  }

  // late in the hand the table tightens: few tiles left, every discard matters
  $: late = view.phase === 'playing' && view.wallRemaining <= 10;
  $: final = view.phase === 'playing' && view.wallRemaining <= 4;
  // in the last tiles every draw is felt: a tick in the hand
  let lastWall = -1;
  $: if (view.wallRemaining !== lastWall) {
    if (final && lastWall !== -1) {
      haptic(view.wallRemaining === 0 ? [30, 40, 30, 40, 60] : 18);
      play('beat');
    }
    lastWall = view.wallRemaining;
  }

  // does the result card fit without scrolling? (then a flick on it is a react)
  let overlayFits = false;
  function cardFits(node: HTMLElement) {
    const check = () => (overlayFits = node.scrollHeight <= node.clientHeight + 1);
    const ro = new ResizeObserver(check);
    ro.observe(node);
    if (node.firstElementChild) ro.observe(node.firstElementChild);
    check();
    return { destroy: () => ro.disconnect() };
  }

  /** a newly revealed dora indicator flips face-up */
  function flipIn(_node: Element, { delay = 0 } = {}) {
    return { delay, duration: 520, css: (t: number) => `transform: perspective(200px) rotateY(${(1 - t) * 180}deg) scale(${1 + 0.25 * Math.sin(t * Math.PI)}); opacity:${t < 0.5 ? 0.3 : 1}` };
  }
  // only draw the pond's frame once a seat has something in it, so the opening
  // board isn't a ring of empty outlined pills

  /** the finished game as an mjai log (JSON lines) */
  async function saveLog() {
    try {
      const [r, { toMjaiLog }] = await Promise.all([fetchRecord(), import('@mahjong/engine')]);
      const lines = toMjaiLog(r.seed, r.rules, r.actions, r.names).map((e) => JSON.stringify(e)).join('\n') + '\n';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([lines], { type: 'application/x-ndjson' }));
      a.download = `riichi-${location.hash.slice(1)}.mjai.jsonl`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch (e) {
      errorMsg.set((e as Error).message);
    }
  }
</script>

<div class="wrap">
  <div class="board" class:late class:final class:droptarget={$discardArmed} class:spotting={$spotKind != null} bind:clientWidth={boardW} bind:clientHeight={boardH} bind:this={boardEl}>
    <MatArt />
    {#if !review}<Reacts you={view.you} names={view.seats.map((s) => s.name)} onSend={onReact} />{/if}
    <!-- discards around a central scoreboard hub -->
    <div class="square" style="--wm:{wm}px;--hm:{HM}px">
      <!-- an ensō brushed on the cloth around the hub (pre-baked image) -->
      <img class="enso" src="{BASE}art/enso.svg" alt="" />
      <!-- one identical play area per seat; sides are the same rectangle rotated
           90, toimen 180. Discards sit top-right with melds inline to their right. -->
      <div class="area you" class:turn={isTurn(you)} role="group" aria-label="{seatOf(you).name}: discards and calls"><Pond discards={seatOf(you).discards} size={PT} latest={latestSeat === you} reserve={seatOf(you).melds.length > 0} furi={furiTiles[you]} /><MeldRow melds={seatOf(you).melds} owner={you} size={PT} fit /></div>
      <div class="area top" class:turn={isTurn(top)} role="group" aria-label="{seatOf(top).name}: discards and calls"><Pond discards={seatOf(top).discards} size={PT} latest={latestSeat === top} reserve={seatOf(top).melds.length > 0} furi={furiTiles[top]} /><MeldRow melds={seatOf(top).melds} owner={top} size={PT} fit /></div>
      <div class="area left" class:turn={isTurn(left)} role="group" aria-label="{seatOf(left).name}: discards and calls"><Pond discards={seatOf(left).discards} size={PT} latest={latestSeat === left} reserve={seatOf(left).melds.length > 0} furi={furiTiles[left]} /><MeldRow melds={seatOf(left).melds} owner={left} size={PT} fit /></div>
      <div class="area right" class:turn={isTurn(right)} role="group" aria-label="{seatOf(right).name}: discards and calls"><Pond discards={seatOf(right).discards} size={PT} latest={latestSeat === right} reserve={seatOf(right).melds.length > 0} furi={furiTiles[right]} /><MeldRow melds={seatOf(right).melds} owner={right} size={PT} fit /></div>

      <div class="hub" class:compact={sticksInside} style="scale:{hubScale}" bind:offsetHeight={hubH}>
        <div class="pseat t" class:hostable={host} role="button" aria-disabled={!host} tabindex={host ? 0 : -1} on:click={() => openHostMenu(top)} on:keydown={plateKey(top)} class:turn={isTurn(top)} class:riichi={seatOf(top).riichi} class:away={$away.includes(top)}>
          <span class="w" class:dealer={top === view.dealer}>{seatLetter(top)}</span>
          <span class="n">{seatOf(top).name}</span>
          <span class="s">{seatOf(top).score.toLocaleString()}</span>
          {#if seatOf(top).riichi}<span class="rstick" title="riichi"></span>{/if}<SeatClock clock={$clocks[top]} />
        </div>
        <div class="hmid">
          <div class="plane">
            <div class="pseat l" class:hostable={host} role="button" aria-disabled={!host} tabindex={host ? 0 : -1} on:click={() => openHostMenu(left)} on:keydown={plateKey(left)} class:turn={isTurn(left)} class:riichi={seatOf(left).riichi} class:away={$away.includes(left)}>
              <span class="w" class:dealer={left === view.dealer}>{seatLetter(left)}</span>
              <span class="n">{seatOf(left).name}</span>
              <span class="s">{seatOf(left).score.toLocaleString()}</span>
          {#if seatOf(left).riichi}<span class="rstick" title="riichi"></span>{/if}<SeatClock clock={$clocks[left]} />
            </div>
          </div>
          <div class="core">
            <span class="rk" aria-hidden="true">{ROUND_KANJI[view.roundWind] ?? ''}</span>
            <div class="round">{windName(view.roundWind)} {view.kyoku}</div>
            <div class="dora">
              {#each view.doraIndicators as ind, i (i)}<span class="dind" in:flipIn><Tile kind={ind} size={z(26)} /></span>{/each}
            </div>
            <div class="wall" class:cd={final}>
              {#key view.wallRemaining}<b class="wn">{view.wallRemaining}</b>{/key}<span>{final ? (view.wallRemaining === 1 ? 'tile' : 'tiles') : 'left'}</span>
            </div>
          </div>
          <div class="plane">
            <div class="pseat r" class:hostable={host} role="button" aria-disabled={!host} tabindex={host ? 0 : -1} on:click={() => openHostMenu(right)} on:keydown={plateKey(right)} class:turn={isTurn(right)} class:riichi={seatOf(right).riichi} class:away={$away.includes(right)}>
              <span class="w" class:dealer={right === view.dealer}>{seatLetter(right)}</span>
              <span class="n">{seatOf(right).name}</span>
              <span class="s">{seatOf(right).score.toLocaleString()}</span>
          {#if seatOf(right).riichi}<span class="rstick" title="riichi"></span>{/if}<SeatClock clock={$clocks[right]} />
            </div>
          </div>
        </div>
        <!-- the table's sticks, in the open mat just below the hub: honba (100)
             and riichi deposits (1000) -->
        {#if view.honba > 0 || view.riichiSticks > 0}
          <div class="tsticks">
            {#if view.honba > 0}
              <div class="pile" title="{view.honba} honba">
                <div class="sticks">{#each Array(Math.min(view.honba, 5)) as _}<i class="stick honba"></i>{/each}</div>
                <b>{view.honba}</b>
              </div>
            {/if}
            {#if view.riichiSticks > 0}
              <div class="pile" title="{view.riichiSticks} riichi deposit{view.riichiSticks === 1 ? '' : 's'}">
                <div class="sticks">{#each Array(Math.min(view.riichiSticks, 5)) as _}<i class="stick dep"></i>{/each}</div>
                <b>{view.riichiSticks}</b>
              </div>
            {/if}
          </div>
        {/if}
        <div class="pseat b" class:turn={isTurn(you)} class:riichi={seatOf(you).riichi} class:away={$away.includes(you)}>
          <span class="w" class:dealer={you === view.dealer}>{seatLetter(you)}</span>
          <span class="n">{seatOf(you).name}</span>
          <span class="s">{seatOf(you).score.toLocaleString()}</span>
          {#if seatOf(you).riichi}<span class="rstick" title="riichi"></span>{/if}<SeatClock clock={$clocks[you]} />
        </div>
      </div>

    </div>
  </div>

  <HandBar {view} {onAct} {review} {coach} {simple} {refusals} {furitenMark}>
    <svelte:fragment slot="controls"><slot name="controls" /></svelte:fragment>
  </HandBar>

  {#if view.phase !== 'playing' && (view.lastResult || view.standings)}
    <!-- a card that fits takes flicks (reacts); one that scrolls keeps its scrolling -->
    <div class="overlay" class:flick={overlayFits} class:afterwin={winBeat} use:cardFits>
      <div class="panel paper" style={cardZoom > 1 ? `zoom:${cardZoom}` : undefined}>
        {#if view.standings}
          <div class="endhead">
            <Seal text="終局" tone="sumi" size={58} slam />
            <h2 class="serif">Final standings</h2>
          </div>
          <ol class="podium">
            {#each view.standings as st, i}
              {@const n = view.standings?.length ?? 4}
              <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
              <li class="p{st.placement}" data-seat={st.seat} on:click={() => (follow = st.seat)} in:fly={{ y: 24, duration: 420, delay: 250 + (n - 1 - i) * 160, easing: backOut }}>
                {#if st.placement === 1}
                  <Seal text="一位" tone="gold" size={54} slam delay={250 + (n - 1) * 160 + 200} />
                {:else}
                  <span class="pk">{PLACE_KANJI[st.placement - 1]}</span>
                {/if}
                <span class="pn">
                  <span class="nm rname">{seatOf(st.seat).name}</span>
                  <span class="sc">{st.score.toLocaleString()}{#if again.includes(st.seat)}<span class="in">&nbsp;· ready</span>{/if}
                  {#if elo?.get(keyOf(seatOf(st.seat).name))}
                    {@const c = elo.get(keyOf(seatOf(st.seat).name))}
                    <span class="elo">Elo {c?.elo} <b class:neg={(c?.by ?? 0) < 0}>{(c?.by ?? 0) < 0 ? '−' : '+'}{Math.abs(c?.by ?? 0)}</b></span>
                  {/if}</span>
                </span>
                <span class="fp" class:neg={st.finalPoints < 0}>{st.finalPoints > 0 ? '+' : ''}{st.finalPoints}</span>
              </li>
            {/each}
          </ol>
          {#if $lobby?.session?.games}
            <!-- several games at this table: the running total, this game included -->
            <div class="session">
              <span class="slabel">Session · {$lobby.session.games + 1} games</span>
              {#each view.standings as st}
                {@const total = ($lobby.session.totals[st.seat] ?? 0) + st.finalPoints}
                <span class="sv"><b>{seatOf(st.seat).name}</b> <i class:neg={total < 0}>{total > 0 ? '+' : ''}{Math.round(total * 10) / 10}</i></span>
              {/each}
            </div>
          {/if}
          {#if !review && $stats.games}
            {@const sm = summary($stats)}
            <!-- your record on this device, this game included -->
            <div class="session record" aria-label="your record">
              <span class="slabel">Your record · {$stats.games} game{$stats.games === 1 ? '' : 's'}</span>
              <span class="sv">avg place <i>{sm.avgPlace.toFixed(2)}</i></span>
              <span class="sv">1st <i>{$stats.places[0]}</i></span>
              <span class="sv">win <i>{Math.round(sm.winRate * 100)}%</i></span>
              <span class="sv">deal-in <i class="neg">{Math.round(sm.dealInRate * 100)}%</i></span>
              {#if $stats.best}
                <span class="sv">best <i>{$stats.best.yakuman ? 'yakuman' : $stats.best.limit || `${$stats.best.han}·${$stats.best.fu}`} {$stats.best.points.toLocaleString()}</i></span>
              {/if}
            </div>
          {/if}
          {#if scores}
            <div class="graph">
              <ScoreGraph names={[0, 1, 2, 3].map((s) => seatOf(s).name)} {scores} rounds={$history} focus={follow ?? you} />
            </div>
          {/if}
          {#if $history.length}
            <!-- the whole game, hand by hand -->
            <ol class="hands">
              {#each $history as hnd}
                {@const mine = hnd.deltas[you] ?? 0}
                <li>
                  <span class="hl">{ROUND_KANJI[hnd.wind] ?? ''}{hnd.kyoku}{#if hnd.honba}<small>·{hnd.honba}</small>{/if}</span>
                  <span class="ho">
                    {#if hnd.type === 'win'}
                      {#each hnd.wins as w, i}{i ? ', ' : ''}<b>{seatOf(w.seat).name}</b> {w.tsumo ? 'tsumo' : 'ron'} {w.yakuman ? 'yakuman' : `${w.han}·${w.fu}`}{/each}
                    {:else if hnd.nagashi?.length}
                      nagashi · {hnd.nagashi.map((x) => seatOf(x).name).join(', ')}
                    {:else}
                      {hnd.type === 'draw' ? 'draw' : 'abort'}
                    {/if}
                  </span>
                  <span class="hd" class:pos={mine > 0} class:neg={mine < 0}>{mine > 0 ? '+' : ''}{mine === 0 ? '·' : mine.toLocaleString()}</span>
                </li>
              {/each}
            </ol>
          {/if}
          {#if !review}
            <div class="afterlinks">
              {#if onReplay}<button class="btn ghost replaybtn" on:click={onReplay}>Replay the game</button>{/if}
              <button class="loglink" on:click={saveLog}>Game log · mjai</button>
            </div>
          {/if}
          {#if again.includes(you)}
            <button class="btn primary next" disabled>Waiting for {waitingFor.length > 1 ? `${waitingFor.length} players` : waitingFor[0] ?? '…'}</button>
          {:else}
            <button class="btn primary next" on:click={onNewGame}>{review ? 'Close replay' : 'Play again'}</button>
          {/if}
        {:else if view.lastResult}
          {@const r = view.lastResult}
          {#if r.type === 'win'}
            {#each r.wins as w}
              {@const open = (w.melds ?? []).filter((m) => m.type !== 'ankan').length > 0}
              {@const lk = LIMIT_KANJI[w.score.limit]}
              <div class="win">
                <div class="whorow">
                  <span class="bigseal"><Seal text={w.tsumo ? '自摸' : '栄和'} size={86} slam /></span>
                  <span class="whotext">
                    <span class="kind">{w.tsumo ? 'Tsumo' : 'Ron'}</span>
                    <span class="who serif">{seatOf(w.seat).name}</span>
                    {#if !w.tsumo}<span class="fromn">off {seatOf(w.from).name}</span>{/if}
                  </span>
                  <span class="hclass">{open ? 'open' : 'closed'}</span>
                </div>
                {#if w.concealed}
                  <!-- one line: an open hand's tiles step down a size to keep its melds beside them -->
                  {@const nm = (w.melds ?? []).length}
                  <div class="winhand">
                    {#each winHand(w.concealed, w.winTile) as t, i}
                      <span class="wt" class:wtile={t.win} style="animation-delay:{380 + i * 35}ms"><Tile kind={t.kind} red={t.red} size={nm >= 2 ? 21 : nm ? 23 : 26} /></span>
                    {/each}
                    {#if nm}
                      <span class="wsep"></span>
                      {#each w.melds ?? [] as m}<span class="wmeld"><MeldRow melds={[m]} owner={w.seat} size={nm >= 2 ? 19 : 21} reveal /></span>{/each}
                    {/if}
                  </div>
                {/if}
                <!-- the indicators, as on the table (and in every log and client) -->
                <div class="dorarow">
                  <span class="dlabel">Dora</span>
                  {#each view.doraIndicators as ind, i (i)}<Tile kind={ind} size={24} />{/each}
                  {#if w.ura?.length}
                    <span class="dlabel ura">Ura</span>
                    {#each w.ura as ind, i (i)}<Tile kind={ind} size={24} />{/each}
                  {/if}
                </div>
                <div class="ledger">
                  {#each w.score.yaku as y, i}
                    <div class="lrow" style="animation-delay:{550 + i * 90}ms">
                      <!-- a yaku with a card opens it: what it is, an example hand -->
                      <span class="ly" class:card={!!YAKU_CARDS[y.name]} role="button" tabindex="0" data-tap aria-disabled={!YAKU_CARDS[y.name]}
                        on:click={() => YAKU_CARDS[y.name] && yakuCard.set(y.name)}
                        on:keydown={(e) => e.key === 'Enter' && YAKU_CARDS[y.name] && yakuCard.set(y.name)}>
                        <span class="yn">{y.name}</span>
                        {#if yakuEnglish(y.name)}<span class="yen">{yakuEnglish(y.name)}</span>{/if}
                      </span>
                      <span class="dots"></span>
                      <span class="lh">{y.han}<small>han</small></span>
                    </div>
                  {/each}
                </div>
                <div class="scoreline">
                  <span class="sl-hf">{w.score.han} han · {w.score.fu} fu</span>
                  {#if w.score.limit}<span class="sl-limit">{w.score.limit}</span>{/if}
                </div>
                <div class="hero">
                  <span class="num serif" use:countUp={{ to: w.score.points, delay: 900, ms: 1000 }}>{w.score.points.toLocaleString()}</span><span class="pts">pts</span>
                  {#if lk}<span class="lseal"><Seal text={lk} tone="gold" size={lk.length > 2 ? 64 : 56} slam delay={1950} /></span>{/if}
                </div>
                {#if (w.honbaPoints ?? 0) + (w.stickPoints ?? 0) > 0}
                  <!-- what the total is made of, so 4 700 for a 2 400 hand isn't a mystery -->
                  <div class="parts">
                    <span>{(w.handPoints ?? 0).toLocaleString()} hand</span>
                    {#if w.honbaPoints}<span>+{w.honbaPoints.toLocaleString()} honba</span>{/if}
                    {#if w.stickPoints}<span>+{w.stickPoints.toLocaleString()} riichi sticks</span>{/if}
                  </div>
                {/if}
              </div>
            {/each}
          {:else}
            <div class="endhead">
              <Seal text="流局" tone="sumi" size={64} slam />
              <h2 class="serif">{r.type === 'draw' ? 'Exhaustive draw' : 'Abortive draw'}</h2>
            </div>
            {#if r.type === 'draw'}
              {#if r.nagashi?.length}
                <div class="nagashi"><b>Nagashi mangan</b> · {r.nagashi.map((x) => seatOf(x).name).join(', ')}</div>
              {/if}
              {#if r.tenpaiHands?.length}
                <!-- the tenpai hands, face up -->
                {#each r.tenpaiHands as th}
                  <div class="tenpaihand">
                    <span class="tname">{seatOf(th.seat).name} <i class="ttag">tenpai</i></span>
                    <span class="ttiles">
                      {#each th.concealed as t}<Tile kind={t.kind} red={t.red} size={22} />{/each}
                      {#each th.melds as m}<span class="wmeld"><MeldRow melds={[m]} owner={th.seat} size={17} reveal /></span>{/each}
                    </span>
                  </div>
                {/each}
              {:else}
                <div class="tenpai">Nobody tenpai</div>
              {/if}
            {:else if r.reason}
              <div class="tenpai">{ABORT_WHY[r.reason] ?? r.reason}</div>
            {/if}
          {/if}
          <!-- every seat's change this hand -->
          <div class="deltas">
            {#each [you, right, top, left] as seat}
              {@const d = r.deltas[seat] ?? 0}
              <div class="dseat" class:me={seat === you} data-seat={seat}>
                <span class="dw">{seatLetter(seat)}</span>
                <span class="dn rname">{seatOf(seat).name}</span>
                <span class="dv" class:pos={d > 0} class:neg={d < 0}>{d > 0 ? '+' : ''}{d === 0 ? '±0' : d.toLocaleString()}</span>
              </div>
            {/each}
          </div>
          {#if $coachTally}
            <!-- the coach's notes on this hand (practice game, learning table) -->
            <details class="ctally">
              <summary>師 <b>{$coachTally.off.length}</b> off plan{#if $coachTally.good} · <b>{$coachTally.good}</b> ✓{/if}</summary>
              {#if $coachTally.off.length}<ul>{#each $coachTally.off as t}<li>{t}</li>{/each}</ul>{/if}
            </details>
          {/if}
          <button class="btn primary next" on:click={onNext}>Next hand ▸</button>
        {/if}
      </div>
    </div>
  {/if}
</div>

<svelte:window bind:innerHeight={viewH} on:keydown={tableKey} />
<KeyHelp />
{#if host && menuPlayer && hostMenu != null}
  <!-- the host's menu for one seat: hand it to a bot, lock the table -->
  <div class="hmback" role="presentation" on:click={() => (hostMenu = null)}></div>
  <div class="hostmenu paper" role="dialog" aria-label="host">
    <b>{menuPlayer.name}</b>
    {#if !menuPlayer.bot}
      <button class="btn" on:click={() => { onKick?.(hostMenu ?? -1); hostMenu = null; }}>Give the seat to a bot</button>
    {/if}
    <button class="btn" on:click={() => { onLock?.(!$lobby?.locked); hostMenu = null; }}>{$lobby?.locked ? 'Open the table' : 'Lock the table'}</button>
    <button class="btn ghost" on:click={() => (hostMenu = null)}>Close</button>
  </div>
{/if}

<style>
  .wrap {
    user-select: none;
    -webkit-user-select: none;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    height: 100%;
    max-width: 560px;
    margin: 0 auto;
  }
  @media (min-width: 760px) {
    .wrap {
      max-width: 760px;
    }
  }
  @media (min-width: 1000px) {
    .wrap {
      max-width: 920px;
    }
  }
  /* desktop / landscape tablet: a square mat as tall as the screen allows, the
     hand in one row beneath it */
  @media (min-width: 900px) and (min-aspect-ratio: 6/5) {
    .wrap {
      max-width: none;
    }
    .wrap .board {
      width: min(100%, calc(100vh - var(--tray-h, 160px) - 18px));
      max-height: none;
    }
  }
  /* a tapped hand tile: every visible copy on the mat lights up, the rest steps back */
  .board :global(.tile) {
    transition: opacity 0.18s ease;
  }
  .board.spotting :global(.tile:not(.spot)) {
    opacity: 0.38;
  }
  .board :global(.tile.spot) {
    opacity: 1 !important;
    position: relative;
    z-index: 2;
  }
  /* a gold ring hugging the tile; only its glow's opacity pulses (cheap) */
  .board :global(.tile.spot)::after {
    content: '';
    position: absolute;
    inset: -1.5px;
    border-radius: 9% / 6.8%;
    box-shadow: 0 0 0 1.5px #ffe066, 0 0 10px 1px #ffe066;
    pointer-events: none;
    animation: spotpulse 1.4s ease-in-out infinite;
  }
  @keyframes spotpulse {
    50% { opacity: 0.55; }
  }
  .board {
    position: relative;
    /* the mat takes its own touches: flicks there are reacts, not scrolls */
    touch-action: none;
    flex: 1 1 auto;
    align-self: center;
    /* fill the height between the top of the screen and the hand: the four ponds
       frame the open centre (hub) around the edges */
    width: min(100%, 430px);
    height: auto;
    min-height: 0;
    max-height: 720px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 8px;
    margin: 6px auto 0;
    /* dyed cloth: flat indigo-green with uneven dye, framed by a lacquer rim */
    background:
      url('/art/cloth.svg') 0 0 / 400px 400px,
      var(--felt-core);
    border-radius: 22px;
    box-shadow:
      inset 0 0 0 1px color-mix(in srgb, var(--gold) 45%, transparent),
      inset 0 0 0 5px #120c08,
      inset 0 0 0 6px color-mix(in srgb, var(--gold) 22%, transparent),
      inset 0 1px 4px 6px #0000004d,
      0 14px 40px #0008;
    min-height: 0;
    overflow: hidden;
    transition: box-shadow 0.12s ease;
  }
  /* late in the hand ink creeps in from the edges; in the last tiles it breathes */
  .board::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    pointer-events: none;
    box-shadow: inset 0 0 0 0 transparent;
    background: #0a0605;
    opacity: 0;
    transition: opacity 1.2s ease;
    z-index: 0;
  }
  .board.late::after {
    opacity: 0.18;
  }
  .board.final::after {
    opacity: 0.3;
    box-shadow: inset 0 0 0 3px color-mix(in srgb, var(--shu) 75%, transparent);
    animation: breathe 1s ease-in-out infinite;
  }
  @keyframes breathe {
    50% { opacity: 0.16; }
  }
  .enso {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 228px;
    height: 228px;
    transform: translate(-50%, -50%) rotate(-12deg);
    pointer-events: none;
    opacity: 0.12;
  }
  /* lit while a tile is dragged over the mat, ready to be discarded */
  .board.droptarget {
    box-shadow:
      inset 0 0 0 1px color-mix(in srgb, var(--gold) 45%, transparent),
      inset 0 0 0 5px #120c08,
      inset 0 0 0 7px color-mix(in srgb, var(--accent) 85%, transparent),
      inset 0 0 60px color-mix(in srgb, var(--accent) 22%, transparent), 0 14px 40px #0008;
  }
  /* faint paper grain over the cloth */
  .board::before {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    opacity: 0.04;
    background-image: var(--grain);
  }
  .square {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
  }
  /* ONE play-area rectangle (--wm × --hm), rendered identically for every seat and
     rotated into place: you 0, toimen 180, left +90, right -90. Discards sit in the
     rectangle's top-right with the open melds inline to their right. */
  /* whose turn it is: their play area is outlined in vermilion */
  .area.turn {
    box-shadow: inset 0 0 0 3px color-mix(in srgb, var(--accent) 75%, transparent);
  }
  .area {
    position: absolute;
    box-sizing: border-box;
    width: var(--wm);
    height: var(--hm);
    display: flex;
    flex-direction: row;
    align-items: flex-start; /* top of the rectangle */
    justify-content: flex-start; /* discards on the left, melds just to their right */
    gap: 16px;
    padding: 6px 11px;
    background: #00000024;
    border-radius: 12px;
    box-shadow: inset 0 0 0 1px #f4ecdc0f;
    overflow: hidden;
  }
  .area.you {
    left: 50%;
    bottom: 10px;
    transform: translateX(-50%);
  }
  .area.top {
    left: 50%;
    top: 10px;
    transform: translateX(-50%) rotate(180deg);
  }
  /* the sides are the same rectangle stood on end: rotate about centre, then
     slide so the (now vertical) bar hugs the left/right edge, centred vertically */
  .area.left {
    top: 50%;
    left: 10px;
    transform: translate(calc(var(--hm) / 2 - var(--wm) / 2), calc(-1 * var(--hm) / 2)) rotate(90deg);
  }
  .area.right {
    top: 50%;
    right: 10px;
    transform: translate(calc(var(--wm) / 2 - var(--hm) / 2), calc(-1 * var(--hm) / 2)) rotate(-90deg);
  }

  /* ---- central scoreboard hub: a flat compass plate ---- */
  .hub {
    /* centred without a transform, so `scale` shrinks it about its own centre */
    position: absolute;
    inset: 0;
    margin: auto;
    height: fit-content;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 5px;
    width: 150px;
    color: #f1e9d8;
    background: #1b1814f0;
    border: 1px solid color-mix(in srgb, var(--gold) 30%, transparent);
    border-radius: 14px;
    padding: 7px 6px;
    box-shadow: 0 10px 26px #0000008c, inset 0 1px 0 #ffffff12, inset 0 0 0 3px #00000040;
  }
  .hmid {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-height: 104px;
  }
  .pseat {
    display: flex;
    align-items: center;
    gap: 5px;
    border-radius: 8px;
    padding: 3px 6px;
    background: transparent;
  }
  .pseat.t,
  .pseat.b {
    justify-content: center;
  }
  /* left/right seats: rotated to face their player, centred in a narrow lane */
  .plane {
    position: relative;
    width: 24px;
    flex: none;
    align-self: stretch;
  }
  .pseat.l,
  .pseat.r {
    position: absolute;
    top: 50%;
    left: 50%;
    gap: 5px;
    white-space: nowrap;
  }
  .pseat.l {
    transform: translate(-50%, -50%) rotate(90deg);
  }
  .pseat.r {
    transform: translate(-50%, -50%) rotate(-90deg);
  }
  /* seat wind: a brushed kanji; the dealer's sits in a small vermilion seal */
  .pseat .w {
    display: inline-grid;
    place-items: center;
    width: 20px;
    height: 20px;
    flex: none;
    border-radius: 4px;
    color: #cfc4ae;
    font: 400 17px/1 var(--brush);
  }
  .pseat .w.dealer {
    background: var(--shu);
    color: #fff3e4;
    font-size: 15px;
    box-shadow: inset 0 0 0 1.5px var(--shu), inset 0 0 0 2.5px #fff3e4aa;
    transform: rotate(-4deg);
  }
  /* a bot is playing this seat while its player is away */
  .pseat.away .n,
  .pseat.away .s {
    opacity: 0.5;
    font-style: italic;
  }
  .pseat .n {
    font-size: 11.5px;
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 62px;
  }
  .pseat.l .n,
  .pseat.r .n {
    max-width: 44px;
  }
  .pseat .s {
    font-size: 11.5px;
    font-weight: 800;
    color: #d3e2db;
    font-variant-numeric: tabular-nums;
  }
  /* whose turn: a soft vermilion wash under the name, no box */
  .pseat.turn {
    background: color-mix(in srgb, var(--accent) 24%, transparent);
  }
  .pseat.turn .n {
    color: #fff;
  }
  .pseat {
    position: relative;
  }
  .pseat.hostable {
    cursor: pointer;
  }
  .pseat.hostable:hover .n {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .hmback {
    position: fixed;
    inset: 0;
    z-index: 60;
  }
  .hostmenu {
    position: fixed;
    z-index: 61;
    left: 50%;
    top: 40%;
    translate: -50% -50%;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 220px;
    max-width: 90vw;
    padding: 16px;
    border-radius: 12px;
    box-shadow: 0 16px 40px #000a;
  }
  .hostmenu b {
    font-family: var(--serif);
    font-size: 18px;
    text-align: center;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* a riichi player's 1000-point stick, laid just under their name */
  .rstick {
    position: absolute;
    left: 6px;
    right: 6px;
    bottom: -3px;
    height: 5px;
    border-radius: 3px;
    background: radial-gradient(circle at 50% 50%, #e5484d 0 1.8px, transparent 2.2px), #f4f1ea;
    box-shadow: 0 1px 3px #0009;
    animation: stickin 0.3s cubic-bezier(0.2, 1.4, 0.4, 1) both;
  }
  @keyframes stickin {
    from { transform: translateY(-6px); opacity: 0; }
  }
  /* table sticks: on the mat just below the hub */
  .tsticks {
    position: absolute;
    top: 100%;
    left: 50%;
    transform: translateX(-50%);
    margin-top: 12px;
    display: flex;
    gap: 18px;
    align-items: center;
    pointer-events: none;
  }
  /* small boards: the sticks sit inside the plate instead of on your pond */
  .hub.compact .tsticks {
    position: static;
    transform: none;
    margin: 2px auto 0;
    gap: 10px;
    justify-content: center;
  }
  .hub.compact .stick {
    width: 30px;
    height: 6px;
  }
  .pile {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .sticks {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .pile b {
    font-size: 12px;
    font-weight: 800;
    color: #ffffffc8;
    font-variant-numeric: tabular-nums;
  }
  .stick {
    display: block;
    width: 44px;
    height: 8px;
    border-radius: 2px;
    box-shadow: 0 1px 2px #0008;
  }
  /* 100-point (honba) stick: eight dots in the middle, 4 rows of 2 */
  .stick.honba {
    position: relative;
    background: #f4f1ea;
  }
  .stick.honba::before {
    content: '';
    position: absolute;
    left: 50%;
    top: 50%;
    width: 14px; /* 4 dot pitches along the stick */
    height: 6px; /* 2 dot pitches across it */
    transform: translate(-50%, -50%);
    background: radial-gradient(circle, #1d2a25 0 1px, transparent 1.3px) 0 0 / 3.5px 3px repeat;
  }
  /* 1000-point (riichi deposit) stick: one red dot */
  .stick.dep {
    background: radial-gradient(circle at 50% 50%, #e5484d 0 2.2px, transparent 2.6px), #f4f1ea;
  }
  .core {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    padding: 0 2px;
    flex: 1;
    min-width: 0;
  }
  .round {
    position: relative;
    font-family: var(--serif);
    font-size: 16px;
    font-weight: 800;
    letter-spacing: 0.5px;
    white-space: nowrap;
  }
  /* the round wind, brushed large and faint behind the centre */
  .rk {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -54%);
    font-family: var(--brush);
    font-size: 92px;
    line-height: 1;
    color: #f4ecdc;
    opacity: 0.06;
    pointer-events: none;
  }
  .dind {
    display: inline-block;
    line-height: 0;
  }
  .dora {
    display: flex;
    gap: 3px;
    align-items: center;
  }
  .wall {
    display: flex;
    align-items: baseline;
    gap: 3px;
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: #ffffff90;
  }
  .wall b {
    font-family: var(--serif);
    font-size: 17px;
    font-weight: 800;
    color: #fff;
    letter-spacing: 0;
    font-variant-numeric: tabular-nums;
    transition: color 0.4s ease;
  }
  /* under 10: the count turns vermilion and pops on every draw */
  .late .wall b {
    color: #ff8a68;
    display: inline-block;
    animation: tick 0.35s cubic-bezier(0.3, 1.6, 0.5, 1);
  }
  @keyframes tick {
    from { transform: scale(1.6); }
  }
  /* the last 4: the count takes over the centre — huge, slammed in on each
     draw with a ripple, then beating like a heart */
  .wall.cd {
    position: relative;
    flex-direction: column;
    align-items: center;
    gap: 0;
    margin-top: -2px;
  }
  .final .wall.cd b {
    position: relative;
    font-size: 40px;
    line-height: 1;
    color: #ff5a3a;
    animation: slamin 0.45s cubic-bezier(0.3, 1.7, 0.5, 1), beat 1s 0.45s ease-in-out infinite;
  }
  .final .wall.cd b::after {
    content: '';
    position: absolute;
    left: 50%;
    top: 50%;
    width: 46px;
    height: 46px;
    margin: -23px 0 0 -23px;
    border-radius: 50%;
    border: 2px solid #ff5a3a;
    animation: ripple 1s ease-out infinite;
  }
  .final .wall.cd span {
    color: #ff8a68;
    font-weight: 800;
    letter-spacing: 2px;
  }
  @keyframes slamin {
    0% { transform: scale(2.6) rotate(-8deg); opacity: 0; }
    60% { transform: scale(0.9); opacity: 1; }
  }
  @keyframes beat {
    0%, 45%, 100% { transform: scale(1); }
    12% { transform: scale(1.3); }
    24% { transform: scale(1.05); }
    34% { transform: scale(1.22); }
  }
  @keyframes ripple {
    0% { transform: scale(0.6); opacity: 0.9; }
    100% { transform: scale(2); opacity: 0; }
  }
  /* the hub's rim goes vermilion and the whole plate thumps with the beat */
  .final .hub {
    border-color: #ff5a3a;
    animation: hubbeat 1s ease-in-out infinite;
  }
  @keyframes hubbeat {
    0%, 45%, 100% { transform: scale(1); box-shadow: 0 10px 26px #0000008c, 0 0 0 0 transparent; }
    12% { transform: scale(1.035); box-shadow: 0 10px 26px #0000008c, 0 0 0 3px #ff5a3a66; }
    34% { transform: scale(1.025); }
  }
  .final .rk {
    color: #ff5a3a;
    opacity: 0.1;
  }

  /* centred when it fits, scrollable when the card is taller than the screen */
  .overlay {
    position: fixed;
    inset: 0;
    background: #0b0907ee;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    padding: 20px;
    z-index: 20;
  }
  .overlay > .panel {
    margin: auto;
  }
  /* after a win the cut-in plays on the table first; the card follows it in */
  .overlay.afterwin {
    animation: cardin 0.35s 1.3s both;
  }
  @keyframes cardin {
    from { opacity: 0; }
  }
  /* reacts: a card that fits takes every flick; one that scrolls keeps
     vertical panning (sideways flicks and the hold ring still react) */
  .overlay {
    touch-action: pan-y;
  }
  .overlay.flick {
    touch-action: none;
  }
  @media (max-width: 360px) {
    .overlay {
      padding: 44px 10px 16px; /* room for the seal hanging off the card */
    }
    .panel {
      padding: 18px 14px;
    }
    .hero {
      font-size: 44px;
      flex-wrap: wrap;
    }
    .lseal {
      position: static;
      transform: none;
      margin-left: auto;
    }
    .deltas {
      grid-template-columns: 1fr;
    }
  }
  .panel {
    border-radius: 18px;
    padding: 22px 24px;
    min-width: 284px;
    width: min(100%, 460px);
    animation: rise 0.45s 0.25s cubic-bezier(0.2, 1, 0.3, 1) both;
  }
  @keyframes rise {
    from { transform: translateY(26px); opacity: 0; }
  }
  .panel h2 {
    margin: 0;
    font-size: 22px;
    font-weight: 800;
    color: var(--text);
  }
  .endhead {
    display: flex;
    align-items: center;
    gap: 16px;
    margin: -4px 0 16px;
  }
  /* final standings as a podium: 1st large, the rest stepping down */
  .podium {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .podium li {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 10px 12px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--text) 4%, transparent);
  }
  .podium li.p1 {
    padding: 14px 14px;
    background:
      color-mix(in srgb, var(--gold) 10%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--gold) 45%, transparent);
  }
  .pk {
    width: 54px;
    text-align: center;
    font-family: var(--brush);
    font-size: 30px;
    line-height: 1;
    color: var(--muted);
  }
  .pn { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  .pn .nm { font-family: var(--serif); font-weight: 800; font-size: 17px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .p1 .pn .nm { font-size: 22px; }
  .pn .sc { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .elo { display: inline-block; margin-left: 8px; }
  .elo b { color: var(--good); }
  .elo b.neg { color: var(--bad); }
  .graph { margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--line); }
  .pn .in { color: var(--good); font-weight: 700; }
  .podium .fp { font-family: var(--serif); font-weight: 800; font-size: 20px; color: var(--good); font-variant-numeric: tabular-nums; }
  .p1 .fp { font-size: 26px; color: var(--gold); }
  .podium .fp.neg { color: var(--bad); }
  .win { margin: 2px 0 10px; }
  .whorow { display: flex; align-items: center; gap: 14px; }
  /* the seal hangs off the panel's top-left corner, stamped half over the edge */
  .bigseal {
    margin: -48px 0 0 -38px;
    filter: drop-shadow(0 8px 16px #0008);
  }
  .whotext { display: flex; flex-direction: column; min-width: 0; }
  .kind {
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 3px;
    text-transform: uppercase;
    color: var(--shu);
  }
  .who { font-weight: 800; font-size: 24px; line-height: 1.1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .fromn { font-size: 13px; color: var(--muted); font-weight: 600; }
  .hclass {
    margin-left: auto;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    align-self: flex-start;
    color: var(--muted);
    border: 1px solid var(--line);
    border-radius: 999px;
    padding: 2px 9px;
  }
  .winhand {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    align-items: flex-end;
    margin: 10px 0;
    padding: 8px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--felt-edge) 85%, transparent);
    box-shadow: inset 0 2px 8px #0006;
  }
  /* the winning hand is laid down tile by tile */
  .wt {
    line-height: 0;
    animation: lay 0.32s cubic-bezier(0.2, 1.3, 0.4, 1) both;
  }
  @keyframes lay {
    from { transform: translateY(-14px) rotate(-6deg); opacity: 0; }
  }
  .wsep {
    width: 1px;
    align-self: stretch;
    margin: 2px 6px;
    background: #ffffff1f;
  }
  .wmeld {
    margin-right: 4px;
    line-height: 0;
  }
  .wmeld :global(.melds) {
    border-bottom: none;
    margin: 0;
    padding: 0;
  }
  .wt.wtile {
    margin-top: -6px; /* lift the winning tile a touch, in its group */
  }
  .wtile :global(.tile img) {
    filter: drop-shadow(2px 0 0 var(--gold)) drop-shadow(-2px 0 0 var(--gold))
      drop-shadow(0 2px 0 var(--gold)) drop-shadow(0 -2px 0 var(--gold));
  }
  .ledger { display: flex; flex-direction: column; gap: 7px; margin: 12px 0 2px; }
  .lrow { display: flex; align-items: center; gap: 8px; animation: rise 0.35s cubic-bezier(0.2, 1, 0.3, 1) both; }
  .ly { display: flex; flex-direction: column; white-space: nowrap; }
  .yn { font-size: 14px; font-weight: 800; color: var(--text); }
  .yen { font-size: 10px; color: var(--muted); margin-top: 1px; letter-spacing: 0.2px; }
  .dots { flex: 1; border-bottom: 1px dotted color-mix(in srgb, var(--text) 22%, transparent); align-self: center; }
  .lh { color: var(--text); font-weight: 800; font-variant-numeric: tabular-nums; white-space: nowrap; align-self: center; }
  .lh small { font-size: 10px; font-weight: 600; opacity: 0.6; margin-left: 2px; }
  .dorarow {
    display: flex;
    align-items: center;
    gap: 4px;
    margin: 10px 0 2px;
  }
  .dlabel {
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    color: var(--muted);
    margin-right: 4px;
  }
  .scoreline {
    display: flex;
    align-items: baseline;
    gap: 10px;
    margin-top: 10px;
  }
  .sl-hf { font-size: 14px; font-weight: 700; color: var(--text); font-variant-numeric: tabular-nums; }
  .sl-limit {
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 2px;
    text-transform: uppercase;
    color: var(--gold);
  }
  .hero {
    position: relative;
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-size: 60px;
    font-weight: 800;
    line-height: 1;
    color: var(--gold);
    font-variant-numeric: tabular-nums;
    margin-top: 4px;
    animation: heropop 0.45s 0.8s cubic-bezier(0.2, 1.2, 0.3, 1) both;
  }
  .num { min-width: 0; }
  /* short phones: the whole result fits above the pinned Next button — each
     yaku's gloss moves up beside its name, the hand and the big number shrink */
  @media (max-height: 700px) {
    .ly { flex-direction: row; align-items: baseline; gap: 6px; min-width: 0; overflow: hidden; }
    .yen { margin-top: 0; overflow: hidden; text-overflow: ellipsis; }
    .lrow { padding: 2px 0; }
    .hero { font-size: 40px; }
    .panel { padding-top: 16px; padding-bottom: 14px; }
  }
  .lseal {
    position: absolute;
    right: -6px;
    top: 50%;
    transform: translateY(-50%);
    filter: drop-shadow(0 6px 12px #0009);
  }
  .pts { font-size: 13px; font-weight: 700; color: var(--muted); letter-spacing: 1px; text-transform: uppercase; }
  @keyframes heropop {
    from { transform: scale(0.72); opacity: 0; }
    to { transform: scale(1); opacity: 1; }
  }
  .tenpai { color: var(--muted); margin-top: 8px; }
  .ttag { font-style: normal; font-size: 0.75em; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; color: var(--good); }
  /* the game, hand by hand, under the podium */
  .hands {
    list-style: none;
    margin: 14px 0 0;
    padding: 10px 0 0;
    border-top: 1px solid var(--line);
    max-height: 30vh;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 12.5px;
  }
  .hands li { display: flex; align-items: baseline; gap: 8px; }
  .hl { width: 34px; flex: none; font-family: var(--brush); font-size: 15px; color: var(--muted); }
  .hl small { font-family: var(--serif); font-size: 10px; }
  .ho { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); }
  .ho b { color: var(--text); font-weight: 700; }
  .hd { font-family: var(--serif); font-weight: 800; font-variant-numeric: tabular-nums; color: var(--muted); }
  .hd.pos { color: var(--good); }
  .hd.neg { color: var(--bad); }
  .session {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    margin-top: 12px;
    padding-top: 10px;
    border-top: 1px solid var(--line);
    font-size: 12.5px;
  }
  .slabel { width: 100%; font-size: 10px; letter-spacing: 1.5px; text-transform: uppercase; color: var(--muted); }
  .sv i { font-style: normal; font-family: var(--serif); font-weight: 800; color: var(--good); }
  .sv i.neg { color: var(--bad); }
  .afterlinks {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 16px;
    margin-top: 12px;
  }
  .replaybtn {
    padding: 8px 14px;
    font-size: 14px;
  }
  .loglink {
    display: block;
    margin: 0 auto;
    border: 0;
    background: none;
    text-align: center;
    font-size: 12px;
    letter-spacing: 1px;
    color: var(--muted);
  }
  .nagashi { margin-top: 8px; font-size: 14px; }
  .nagashi b { font-family: var(--serif); color: var(--gold); }
  .dlabel.ura { margin-left: 10px; }
  /* the total's parts, under the big number */
  .parts {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    margin-top: 6px;
    font-size: 12px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .tenpaihand {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 10px 0 0;
  }
  .tname { font-family: var(--serif); font-weight: 800; font-size: 14px; }
  .ttiles { display: flex; flex-wrap: wrap; gap: 1px; align-items: flex-end; }
  /* each seat's points change this hand */
  .deltas {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px 14px;
    margin-top: 14px;
    padding-top: 12px;
    border-top: 1px solid var(--line);
  }
  .ly.card { cursor: pointer; }
  .ly.card .yn { text-decoration: underline dotted color-mix(in srgb, var(--text) 40%, transparent); text-underline-offset: 3px; }
  .ctally { margin-top: 10px; font-size: 13px; color: var(--muted); }
  .ctally summary { cursor: pointer; }
  .ctally summary b { color: var(--text); }
  .ctally ul { margin: 6px 0 0; padding-left: 18px; color: var(--text); font-size: 12.5px; line-height: 1.35; }
  .dseat { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
  .dw { font-family: var(--brush); font-size: 15px; color: var(--muted); }
  .dn { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
  .dseat.me .dn { font-weight: 800; }
  .dv { font-family: var(--serif); font-weight: 800; font-size: 15px; font-variant-numeric: tabular-nums; color: var(--muted); }
  .dv.pos { color: var(--good); }
  .dv.neg { color: var(--bad); }
  /* on a short screen the card scrolls: the next step stays pinned in reach */
  .next { width: 100%; margin-top: 16px; padding: 12px; position: sticky; bottom: 0; z-index: 2;
    /* a copy of the card's paper under it hides the rows scrolling past */
    box-shadow: 0 18px 0 0 var(--panel), 0 -8px 14px var(--panel); }
</style>
