<script lang="ts">
  import Table from './components/Table.svelte';
  import Lobby from './components/Lobby.svelte';
  import GameToasts from './components/GameToasts.svelte';
  import CutIn from './components/CutIn.svelte';
  import Seal from './components/Seal.svelte';
  import Landscape from './components/Landscape.svelte';
  import CoachPanel from './components/CoachPanel.svelte';
  import YakuCard from './components/YakuCard.svelte';
  import { courseLabels } from './lib/ui';
  import { showCutin, tierOf, YAKUMAN_KANJI } from './lib/fx';
  import { play as playSound } from './lib/sound';
  import { onMount } from 'svelte';
  import { demoView, demoLobby, demoResult, demoStandings, demoCall, demoBlocked, demoDraw, demoWaits, demoMultiCall, demoFourCalls } from './lib/demo';
  import { view, lobby, mySeat, errorMsg, conn, connect, startGame, sendAction, setRules, sendNext, addBot, kick, closed, notice, unavailable, rejoin, sendRematch, setClock, sendReact, showReact, setLock, setCoach, lastTable } from './lib/net';
  import { canConnect, claimTable, P2P, reachable, trouble } from './lib/p2p';
  import { LIMITS } from '@mahjong/shared';
  import { parseHand } from '@mahjong/engine';
  import { installAutoPlay, auto, queuedDiscard } from './lib/auto';
  import { toasts, history } from './lib/net';
  import { handOrder } from './lib/hand';
  import { installScale } from './lib/ui';
  import { keyOf, ratings } from './lib/players';

  onMount(() => {
    installScale();
    if (!isDemo) installAutoPlay();
    if (demoKind === 'riichi') showCutin('Mika', false);
    // ?demo=win&w=ron|tsumo|mangan|haneman|baiman|sanbaiman|yakuman|kokushi (&loop):
    // each size of win's moment, on the demo table
    if (demoKind === 'win') {
      const w = params.get('w') ?? 'ron';
      const T = (s: string) => parseHand(s).tiles.map((kind) => ({ kind, red: false }));
      const show = () => {
        if (w === 'ron') showCutin('Mika', false, 'ron', 'Ken', { hand: 'Yakuhai (haku)' });
        else if (w === 'tsumo') showCutin('You', true, 'tsumo', undefined, { hand: 'Riichi · Menzen tsumo · Pinfu' });
        else if (w === 'yakuman' || w === 'kokushi') {
          const kokushi = w === 'kokushi';
          const hand = kokushi ? T('19m19p19s1234567z') : T('555z666z777z234m1p');
          const win = kokushi ? { kind: 0, red: false, win: true } : { kind: 9, red: false, win: true };
          const names = kokushi ? ['Kokushi musou'] : ['Daisangen'];
          playSound('yakuman');
          showCutin(kokushi ? 'Ken' : 'You', !kokushi, kokushi ? 'ron' : 'tsumo', kokushi ? 'Aya' : undefined, {
            tier: 3,
            yakuman: { names, kanji: names.map((n) => YAKUMAN_KANJI[n] ?? '役満'), tiles: [...hand, win] },
          });
        } else {
          const limit = w[0]!.toUpperCase() + w.slice(1);
          const tier = tierOf(limit, 0);
          playSound('limit');
          showCutin('Aya', false, 'ron', 'Mika', { tier, limit, hand: `${limit} · Riichi · Tanyao · Iipeikou +2` });
        }
      };
      show();
      if (params.has('loop')) setInterval(show, 6000);
    }
    if (demoKind === 'reacts' || demoKind === 'reactresult') {
      // every seat stamps, over and over: one of each kind
      const you = demoKind === 'reacts' ? demoView.you : demoResult.you;
      const all = () => [0, 1, 2, 3].forEach((s) => showReact(s, (s + you) % 4));
      // ?still: no sample stamps (tests count their own)
      if (!params.has('still')) {
        all();
        setInterval(all, 2400);
      }
    }
    if (demoKind === 'standings') {
      const w = (seat: number, from: number, han: number, fu: number, points: number) => ({ seat, from, tsumo: seat === from, han, fu, points, limit: '', yakuman: 0 });
      history.set([
        { wind: 27, kyoku: 1, honba: 0, type: 'win', wins: [w(0, 1, 5, 30, 12000)], deltas: [12000, -12000, 0, 0] },
        { wind: 27, kyoku: 1, honba: 1, type: 'draw', wins: [], tenpai: [0, 2], deltas: [1500, -1500, 1500, -1500] },
        { wind: 27, kyoku: 2, honba: 0, type: 'win', wins: [w(2, 2, 3, 40, 5200)], deltas: [-1300, -1300, 5200, -2600] },
        { wind: 28, kyoku: 1, honba: 0, type: 'win', wins: [w(1, 0, 2, 30, 2000)], deltas: [-2000, 2000, 0, 0] },
        { wind: 28, kyoku: 4, honba: 0, type: 'win', wins: [w(3, 0, 13, 0, 32000)].map((x) => ({ ...x, yakuman: 1 })), deltas: [-32000, 0, 0, 32000] },
      ]);
    }
    if (demoKind === 'calls') {
      // banners from every side, for review/screenshots
      toasts.set([
        { id: 1, tone: 'call', name: 'Ken', word: 'pon', kana: '碰', tile: 31, side: 'top' },
        { id: 2, tone: 'call', name: 'Mika', word: 'chi', kana: '吃', tile: 5, side: 'right' },
        { id: 3, tone: 'call', name: 'Aya', word: 'kan', kana: '槓', tile: 22, side: 'left' },
        { id: 4, tone: 'call', name: 'You', word: 'pon', kana: '碰', tile: 13, side: 'you' },
      ]);
    }
    if (demoKind === 'features') {
      // showcase the interactive features for review/screenshots
      auto.set({ win: true, passCalls: false, tsumogiri: true });
      queuedDiscard.set([111]); // a 2p tile pre-selected as a premove
      handOrder.set([108, 107, 106, 105, 104, 103, 102, 101, 100, 109, 110, 111, 112]);
      // show the activity-feed callouts for the screenshot/showcase
      toasts.set([
        { id: 1, tone: 'call', name: 'Ken', word: 'pon', kana: '碰', tile: 18, side: 'top' },
        { id: 2, tone: 'call', name: 'Mika', word: 'chi', kana: '吃', tile: 5, side: 'right' },
      ]);
    }
  });

  /** a learning table's coach: told about each move you make */
  let liveCoach: CoachPanel | undefined;
  const params = new URLSearchParams(location.search);
  // /?learn: the course, which runs on this device (loaded only when opened)
  const isLearn = params.has('learn');
  let CourseView: typeof import('./components/course/Course.svelte').default | null = null;
  if (isLearn) import('./components/course/Course.svelte').then((m) => (CourseView = m.default));
  // a learning table labels every tile, as the course does
  $: if (!isLearn) courseLabels.set(!!$lobby?.coach);
  // /?scan: score a hand of real tiles from a photo, on this device (loaded only when opened)
  const isScan = params.has('scan');
  let ScanView: typeof import('./components/scan/Scan.svelte').default | null = null;
  if (isScan) import('./components/scan/Scan.svelte').then((m) => (ScanView = m.default));
  // /?physical: scores and winds for a game with real tiles, the phone in the middle of the table
  const isPhysical = params.has('physical');
  let PhysicalView: typeof import('./components/physical/Physical.svelte').default | null = null;
  if (isPhysical) import('./components/physical/Physical.svelte').then((m) => (PhysicalView = m.default));
  // /?players: Elo, graphs and every game of the people you play with
  const isPlayers = params.has('players');
  let PlayersView: typeof import('./components/Players.svelte').default | null = null;
  if (isPlayers) import('./components/Players.svelte').then((m) => (PlayersView = m.default));
  const isDemo = params.has('demo') || isLearn || isScan || isPhysical || isPlayers;
  const demoKind = params.get('demo');
  let demoRules = demoLobby.rules;
  const onDemoRules = (r: Record<string, unknown>) => {
    demoRules = { ...demoRules, ...r };
  };

  /** an unguessable table id: 10 chars of [a-z0-9] from the crypto RNG */
  const randomId = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => '0123456789abcdefghijklmnopqrstuvwxyz'[b % 36]).join('');

  let tableId = location.hash.replace(/^#/, '').toLowerCase();
  /** came by a link to someone's table (a table made here stays ours through a reload) */
  let invited = true;
  if (!isDemo && !LIMITS.tableId.test(tableId)) {
    tableId = randomId();
    location.hash = tableId;
    sessionStorage.setItem('mahjong.mine', tableId);
    if (P2P) claimTable(tableId);
  }
  invited = sessionStorage.getItem('mahjong.mine') !== tableId;
  // an invite link stays open in this tab
  const target = invited ? '_blank' : undefined;
  /** a game left without its link */
  const unfinished = invited || isDemo ? null : lastTable();
  function goBack() {
    location.hash = unfinished ?? '';
    location.reload();
  }

  let name = localStorage.getItem('mahjong.name') ?? '';
  let nameInput = name;
  // back at a table we already sit at (reload, killed tab, a deploy's reload):
  // take the seat straight back — no name screen
  let joined = !isDemo && !!name && !!localStorage.getItem(`mahjong.token.${tableId}`);
  if (joined) connect(tableId, name);

  function join() {
    const n = nameInput.trim();
    if (!n) return;
    name = n;
    localStorage.setItem('mahjong.name', name);
    connect(tableId, name);
    joined = true;
  }

  // the site may live in a folder (GitHub Pages)
  const home = `${location.origin}${location.pathname}`;
  $: shareUrl = `${home}#${tableId}`;

  $: mine = $ratings.players.find((p) => p.key === keyOf(nameInput));

  let copied = false;
  function copyLink() {
    navigator.clipboard?.writeText(shareUrl).then(() => {
      copied = true;
      setTimeout(() => (copied = false), 1500);
    });
  }

  // hosting, but friends can't reach us (a blip shows nothing)
  let offline = false;
  let blip: ReturnType<typeof setTimeout> | undefined;
  $: {
    clearTimeout(blip);
    if ($reachable === false) blip = setTimeout(() => (offline = true), 5000);
    else offline = false;
  }

  // the replay viewer (and the engine it runs) loads only when asked for
  let ReplayView: any = null;
  // the next game started while the replay was open: it doesn't reopen at its end
  $: if ($view?.phase !== 'game_end') ReplayView = null;
  async function openReplay() {
    ReplayView = (await import('./components/Replay.svelte')).default;
  }
</script>

{#if isLearn}
  {#if CourseView}<svelte:component this={CourseView} />{/if}
{:else if isScan}
  {#if ScanView}<svelte:component this={ScanView} />{/if}
{:else if isPhysical}
  {#if PhysicalView}<svelte:component this={PhysicalView} />{/if}
{:else if isPlayers}
  {#if PlayersView}<svelte:component this={PlayersView} />{/if}
{:else if isDemo && demoKind === 'lobby'}
  <Lobby
    lobby={{ ...demoLobby, rules: demoRules }}
    you={0}
    shareUrl={`${home}#${demoLobby.table}`}
    onStart={() => {}}
    onRules={onDemoRules}
  />
{:else if isDemo && demoKind === 'result'}
  <Table view={demoResult} onAct={() => {}} />
{:else if isDemo && demoKind === 'reacts'}
  <Table view={demoView} onAct={() => {}} onReact={(r) => (showReact(demoView.you, r), true)} />
{:else if isDemo && demoKind === 'reactresult'}
  <Table view={demoResult} onAct={() => {}} onReact={(r) => (showReact(demoResult.you, r), true)} />
{:else if isDemo && demoKind === 'waits'}
  <Table view={demoWaits} onAct={() => {}} />
{:else if isDemo && demoKind === 'draw'}
  <Table view={demoDraw} onAct={() => {}} />
{:else if isDemo && demoKind === 'standings'}
  <Table view={demoStandings} onAct={() => {}} />
{:else if isDemo && demoKind === 'call'}
  <Table view={demoCall} onAct={() => {}} />
{:else if isDemo && demoKind === 'multicall'}
  <Table view={demoMultiCall} onAct={() => {}} />
{:else if isDemo && demoKind === 'fourcalls'}
  <Table view={demoFourCalls} onAct={() => {}} />
{:else if isDemo && demoKind === 'calls'}
  <Table view={demoView} onAct={() => {}} />
{:else if isDemo && demoKind === 'late'}
  <Table view={{ ...demoView, wallRemaining: 3 }} onAct={() => {}} />
{:else if isDemo && demoKind === 'blocked'}
  <Table view={demoBlocked} onAct={() => {}} />
{:else if isDemo && demoKind === 'closed'}
  <Landscape />
  <div class="gate">
    <div class="card paper ended">
      <Seal text="終局" tone="sumi" size={58} />
      <h1 class="serif">Table closed</h1>
      <p>The server restarted for an update.</p>
      <button class="btn primary">Back to the table</button>
    </div>
  </div>
{:else if isDemo}
  <Table view={demoView} onAct={() => {}} />
{:else if !joined}
  <Landscape sun={false} />
  <div class="gate home">
    <main>
      <div class="title">
        <Seal text="麻雀" size={92} slam />
        <h1 class="serif">Riichi</h1>
      </div>
      <form class="sit paper" on:submit|preventDefault={join}>
        <input bind:value={nameInput} placeholder="Your name" aria-label="Your name" maxlength="16" autocomplete="nickname" />
        <button class="btn primary" disabled={!nameInput.trim()}>{invited ? 'Join' : 'Open a table'}</button>
      </form>
      <nav>
        {#if unfinished}<button class="paper wide" on:click={goBack}><i aria-hidden="true">待</i><span><b class="serif">Back to your table</b>Game in progress</span></button>{/if}
        <a class="paper" href="./?physical" {target}><i aria-hidden="true">卓</i><span><b class="serif">Real table</b>Keep the score</span></a>
        <a class="paper" href="./?scan" {target}><i aria-hidden="true">役</i><span><b class="serif">Real tiles</b>Score a photo</span></a>
        <a class="paper" href="./?learn" {target}><i aria-hidden="true">一</i><span><b class="serif">Learn</b>From the first tile</span></a>
        <a class="paper" href="./?learn=app" {target}><i aria-hidden="true">局</i><span><b class="serif">Tour</b>Around the app</span></a>
        <a class="paper wide" href="./?players" {target}><i aria-hidden="true">位</i><span><b class="serif">Players</b>Elo and graphs</span>{#if mine}<strong class="serif">{Math.round(mine.elo)}</strong>{/if}</a>
      </nav>
    </main>
  </div>
{:else if $closed}
  <!-- our place at this table ended: say why, offer the way back -->
  <Landscape />
  <div class="gate">
    <div class="card paper ended">
      <Seal text="終局" tone="sumi" size={58} />
      {#if $closed === 'update'}
        <h1 class="serif">Table closed</h1>
        <p>The server restarted for an update.</p>
        <button class="btn primary" on:click={rejoin}>Back to the table</button>
      {:else if $closed === 'kicked'}
        <h1 class="serif">Removed</h1>
        <p>The host removed you from this table.</p>
        <button class="btn primary" on:click={() => (location.href = home)}>New table</button>
      {:else if $closed === 'seated'}
        <h1 class="serif">Name taken</h1>
        <p>Someone at this table already goes by {name}.</p>
        <button class="btn primary" on:click={() => (location.href = home)}>New table</button>
      {:else if $closed === 'locked'}
        <h1 class="serif">Table locked</h1>
        <p>The host locked this table.</p>
        <button class="btn primary" on:click={() => (location.href = home)}>New table</button>
      {:else if $closed === 'elsewhere'}
        <h1 class="serif">Playing elsewhere</h1>
        <p>Your seat is open in another tab or window.</p>
        <button class="btn primary" on:click={rejoin}>Play here</button>
      {:else}
        <h1 class="serif">Table full</h1>
        <p>Every seat at this table is taken.</p>
        <button class="btn primary" on:click={() => (location.href = home)}>New table</button>
      {/if}
    </div>
  </div>
{:else if !$view && !$lobby && ($trouble === 'unsupported' || $trouble === 'blocked')}
  <!-- never got to the table, and waiting won't help -->
  <Landscape />
  <div class="gate">
    <div class="card paper ended" role="alert">
      <Seal text="否" tone="sumi" size={58} />
      {#if $trouble === 'unsupported'}
        <h1 class="serif">Can't connect</h1>
        <p>This browser doesn't support direct connections to other players. Open the link in another browser.</p>
        <input readonly value={shareUrl} aria-label="Link to the table" on:focus={(e) => e.currentTarget.select()} />
        <button class="btn primary" on:click={copyLink}>{copied ? 'Copied' : 'Copy link'}</button>
      {:else}
        <h1 class="serif">Can't reach the host</h1>
        <p>No direct connection gets through between your network and the host's. Try another network, or the same Wi‑Fi as the host.</p>
        <button class="btn primary" disabled={$conn === 'connecting'} on:click={rejoin}>{$conn === 'connecting' ? 'Trying…' : 'Try again'}</button>
      {/if}
    </div>
  </div>
{:else if $view && ReplayView && $view.phase === 'game_end'}
  <svelte:component this={ReplayView} startSeat={$view.you} onClose={() => (ReplayView = null)} />
{:else if $view}
  <Table view={$view} onAct={(a) => (liveCoach?.judgeAct(a), sendAction(a))} onNext={sendNext} onNewGame={sendRematch} onReplay={openReplay} onReact={sendReact} onKick={kick} onLock={setLock} />
  {#if $lobby?.coach}<CoachPanel bind:this={liveCoach} view={$view} />{/if}
{:else}
  <Lobby lobby={$lobby} you={$mySeat} {shareUrl} alone={P2P && !canConnect()} onStart={startGame} onRules={setRules} onAddBot={addBot} onKick={kick} onClock={setClock} onLock={setLock} onCoach={setCoach} />
{/if}

<!-- phones held sideways: the table needs portrait (a photo of a row of tiles, or a phone lying on the table, doesn't) -->
<div class="rotate" class:off={isScan || isPhysical || isPlayers} aria-hidden="true">
  <svg viewBox="0 0 100 100" width="112" height="112">
    <g class="phone">
      <rect x="32" y="14" width="36" height="72" rx="7" fill="none" stroke="currentColor" stroke-width="4" />
      <line x1="44" y1="78" x2="56" y2="78" stroke="currentColor" stroke-width="4" stroke-linecap="round" />
    </g>
  </svg>
</div>

{#if $notice}
  <div class="notice">{$notice}</div>
{/if}

<GameToasts />
<CutIn />
<YakuCard />

{#if ($conn === 'closed' || $trouble) && !$closed && ($view || $lobby || ($trouble !== 'blocked' && $trouble !== 'unsupported'))}
  <div class="conn" class:down={$unavailable || $trouble}>{$trouble === 'blocked' ? "this network can't reach the host — retrying" : $trouble === 'away' ? 'the host is away — retrying' : $trouble === 'tab' ? 'this table is open in another tab' : $trouble === 'offline' ? "can't get online to find the host — retrying" : $unavailable ? P2P ? 'the host is away — retrying' : 'server unavailable — retrying' : 'reconnecting…'}</div>
{:else if offline && !$closed && canConnect()}
  <div class="conn">friends can't join yet — retrying</div>
{/if}
{#if $errorMsg}
  <div class="toast">{$errorMsg}</div>
{/if}

<style>
  .gate {
    position: relative;
    z-index: 1;
    display: grid;
    place-items: center;
    height: 100%;
    padding: 20px;
  }
  .card {
    border-radius: 18px;
    padding: 28px;
    width: 100%;
    max-width: 360px;
    text-align: center;
  }
  .card h1 {
    margin: 14px 0 4px;
    font-size: 32px;
    font-weight: 800;
  }
  .card p {
    color: var(--muted);
    margin: 0 0 18px;
  }
  .card input {
    width: 100%;
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 10px;
    color: var(--text);
    padding: 12px 14px;
    font-size: 16px;
    margin-bottom: 14px;
  }
  .card .btn {
    width: 100%;
    padding: 12px;
  }
  .toast {
    position: fixed;
    bottom: 20px;
    left: 50%;
    transform: translateX(-50%);
    background: var(--bad);
    color: #fff;
    padding: 10px 18px;
    border-radius: 10px;
    font-size: 14px;
    z-index: 50;
    box-shadow: 0 8px 24px #0007;
  }
  /* ---- the main menu ---- */
  .gate.home {
    display: flex;
    overflow-y: auto;
    padding: 24px 18px max(24px, env(safe-area-inset-bottom));
  }
  main {
    width: 100%;
    max-width: 400px;
    margin: auto;
  }
  .title {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 18px;
    margin-bottom: 30px;
  }
  .title h1 {
    margin: 0;
    font-size: 58px;
    font-weight: 800;
    line-height: 1;
    letter-spacing: -0.5px;
  }
  .sit {
    display: grid;
    gap: 10px;
    padding: 14px;
    border-radius: 16px;
  }
  .sit input {
    width: 100%;
    height: 50px;
    padding: 0 14px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--panel-2);
    color: var(--text);
    font-family: var(--serif);
    font-size: 19px;
  }
  .sit .btn {
    min-height: 50px;
    font-size: 16px;
  }
  nav {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    margin-top: 10px;
  }
  nav a,
  nav button {
    font-family: inherit;
    text-align: left;
    display: flex;
    align-items: center;
    gap: 11px;
    min-width: 0;
    min-height: 66px;
    padding: 8px 12px;
    border-radius: 14px;
    box-shadow: none;
    color: var(--text);
    text-decoration: none;
    transition: transform 0.08s ease, border-color 0.15s ease;
  }
  nav button {
    border-color: color-mix(in srgb, var(--accent) 55%, transparent);
  }
  nav a:hover,
  nav button:hover,
  nav button:focus-visible,
  nav a:focus-visible {
    border-color: var(--accent);
  }
  nav button:active,
  nav a:active {
    transform: scale(0.98);
  }
  nav .wide {
    grid-column: 1 / -1;
  }
  nav i {
    flex: none;
    width: 30px;
    font-family: var(--brush);
    font-size: 31px;
    font-style: normal;
    line-height: 1;
    text-align: center;
    color: var(--accent);
  }
  nav span {
    flex: 1;
    min-width: 0;
    color: var(--muted);
    font-size: 12.5px;
  }
  nav b {
    display: block;
    color: var(--text);
    font-size: 16px;
    line-height: 1.25;
  }
  nav strong {
    color: var(--gold);
    font-size: 24px;
  }
  @media (max-width: 359px) {
    nav a { gap: 7px; padding: 6px 9px; }
    nav i { width: 24px; font-size: 25px; }
    nav b { font-size: 14px; }
  }
  @media (max-height: 640px) {
    .title { margin-bottom: 16px; }
    .title h1 { font-size: 46px; }
    nav a { min-height: 58px; }
  }
  .ended p {
    color: var(--muted);
    margin: 4px 0 18px;
  }
  .ended h1 {
    margin-top: 12px;
  }
  .notice {
    position: fixed;
    top: 14px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 50;
    padding: 8px 14px 8px 12px;
    border-radius: 6px;
    background: #f2e8d4;
    color: #17130f;
    border-left: 5px solid var(--shu);
    font-size: 13px;
    font-weight: 600;
    box-shadow: 0 8px 22px #0008;
    white-space: nowrap;
  }
  /* phone in landscape: an ink overlay with a rotating-phone glyph */
  .rotate {
    display: none;
  }
  /* the phone glyph turns from sideways to upright, pauses, repeats */
  .rotate .phone {
    transform-origin: 50px 50px;
    animation: turn 2.4s cubic-bezier(0.6, 0, 0.3, 1) infinite;
  }
  @keyframes turn {
    0%, 20% { transform: rotate(-90deg); stroke: var(--shu); color: var(--shu); }
    55%, 100% { transform: rotate(0deg); }
  }
  @media (orientation: landscape) and (max-height: 500px) {
    .rotate {
      position: fixed;
      inset: 0;
      z-index: 100;
      display: grid;
      place-items: center;
      background: var(--bg);
      color: var(--text);
    }
    .rotate.off {
      display: none;
    }
  }
  .conn.down {
    background: var(--bad);
    color: #fff;
  }
  .conn {
    position: fixed;
    top: 10px;
    left: 50%;
    transform: translateX(-50%);
    background: var(--warn);
    color: #241a05;
    padding: 5px 14px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    z-index: 50;
  }
</style>
