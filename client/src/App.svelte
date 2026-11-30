<script lang="ts">
  import Table from './components/Table.svelte';
  import Lobby from './components/Lobby.svelte';
  import GameToasts from './components/GameToasts.svelte';
  import InkDefs from './components/InkDefs.svelte';
  import CutIn from './components/CutIn.svelte';
  import Seal from './components/Seal.svelte';
  import Landscape from './components/Landscape.svelte';
  import { showCutin } from './lib/fx';
  import { onMount } from 'svelte';
  import { demoView, demoLobby, demoResult, demoStandings, demoCall, demoBlocked } from './lib/demo';
  import { view, lobby, mySeat, errorMsg, conn, connect, startGame, sendAction, setRules, sendNext, addBot } from './lib/net';
  import { installAutoPlay, auto, queuedDiscard } from './lib/auto';
  import { toasts } from './lib/net';
  import { handOrder } from './lib/hand';
  import { installScale } from './lib/ui';

  onMount(() => {
    installScale();
    if (!isDemo) installAutoPlay();
    if (demoKind === 'riichi') showCutin('Mika', false);
    if (demoKind === 'calls') {
      // banners from every side, for review/screenshots
      toasts.set([
        { id: 1, tone: 'call', name: 'Ken', word: 'pon', kana: 'ポン', tile: 31, side: 'top' },
        { id: 2, tone: 'call', name: 'Mika', word: 'chi', kana: 'チー', tile: 5, side: 'right' },
        { id: 3, tone: 'call', name: 'Aya', word: 'kan', kana: 'カン', tile: 22, side: 'left' },
        { id: 4, tone: 'call', name: 'You', word: 'pon', kana: 'ポン', tile: 13, side: 'you' },
      ]);
    }
    if (demoKind === 'features') {
      // showcase the interactive features for review/screenshots
      auto.set({ win: true, passCalls: false, tsumogiri: true });
      queuedDiscard.set([111]); // a 2p tile pre-selected as a premove
      handOrder.set([108, 107, 106, 105, 104, 103, 102, 101, 100, 109, 110, 111, 112]);
      // show the activity-feed callouts for the screenshot/showcase
      toasts.set([
        { id: 1, tone: 'call', name: 'Ken', word: 'pon', kana: 'ポン', tile: 18, side: 'top' },
        { id: 2, tone: 'call', name: 'Mika', word: 'chi', kana: 'チー', tile: 5, side: 'right' },
      ]);
    }
  });

  const params = new URLSearchParams(location.search);
  const isDemo = params.has('demo');
  const demoKind = params.get('demo');
  let demoRules = demoLobby.rules;
  const onDemoRules = (r: Record<string, unknown>) => {
    demoRules = { ...demoRules, ...r };
  };

  const randomId = () => Math.random().toString(36).slice(2, 8);

  let tableId = location.hash.replace(/^#/, '');
  if (!isDemo && !tableId) {
    tableId = randomId();
    location.hash = tableId;
  }

  let name = localStorage.getItem('mahjong.name') ?? '';
  let nameInput = name;
  let joined = false;

  function join() {
    const n = nameInput.trim();
    if (!n) return;
    name = n;
    localStorage.setItem('mahjong.name', name);
    connect(tableId, name);
    joined = true;
  }

  $: shareUrl = `${location.origin}/#${tableId}`;
</script>

{#if isDemo && demoKind === 'lobby'}
  <Lobby
    lobby={{ ...demoLobby, rules: demoRules }}
    you={0}
    shareUrl={`${location.origin}/#${demoLobby.table}`}
    onStart={() => {}}
    onRules={onDemoRules}
  />
{:else if isDemo && demoKind === 'result'}
  <Table view={demoResult} onAct={() => {}} />
{:else if isDemo && demoKind === 'standings'}
  <Table view={demoStandings} onAct={() => {}} />
{:else if isDemo && demoKind === 'call'}
  <Table view={demoCall} onAct={() => {}} />
{:else if isDemo && demoKind === 'calls'}
  <Table view={demoView} onAct={() => {}} />
{:else if isDemo && demoKind === 'late'}
  <Table view={{ ...demoView, wallRemaining: 3 }} onAct={() => {}} />
{:else if isDemo && demoKind === 'blocked'}
  <Table view={demoBlocked} onAct={() => {}} />
{:else if isDemo}
  <Table view={demoView} onAct={() => {}} />
{:else if !joined}
  <Landscape />
  <div class="gate">
    <div class="card paper">
      <Seal text="麻雀" size={64} slam />
      <h1 class="serif">Riichi</h1>
      <p>Your name at the table</p>
      <input
        bind:value={nameInput}
        placeholder="Your name"
        maxlength="16"
        on:keydown={(e) => e.key === 'Enter' && join()}
      />
      <button class="btn primary" on:click={join} disabled={!nameInput.trim()}>Join</button>
    </div>
  </div>
{:else if $view}
  <Table view={$view} onAct={sendAction} onNext={sendNext} />
{:else}
  <Lobby lobby={$lobby} you={$mySeat} {shareUrl} onStart={startGame} onRules={setRules} onAddBot={addBot} />
{/if}

<InkDefs />
<GameToasts />
<CutIn />

{#if $conn === 'closed'}
  <div class="conn">reconnecting…</div>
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
