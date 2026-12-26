<script lang="ts">
  import type { LobbyState, ClockPreset } from '@mahjong/shared';
  import { tileLabels, toggleLabels } from '../lib/ui';
  import Tile from './Tile.svelte';
  import Seal from './Seal.svelte';
  import Landscape from './Landscape.svelte';
  const WINDS = ['東', '南', '西', '北'];

  export let lobby: LobbyState | null;
  export let you: number | null;
  export let shareUrl: string;
  /** this browser can't take connections: a table for one, with bots */
  export let alone = false;
  export let onStart: () => void;
  export let onRules: (r: Record<string, unknown>) => void = () => {};
  export let onAddBot: () => void = () => {};
  export let onKick: (seat: number) => void = () => {};
  export let onClock: (preset: ClockPreset) => void = () => {};
  export let onLock: (on: boolean) => void = () => {};
  export let onCoach: (on: boolean) => void = () => {};

  let copied = false;
  function copy() {
    navigator.clipboard?.writeText(shareUrl).then(() => {
      copied = true;
      setTimeout(() => (copied = false), 1500);
    });
  }

  $: players = lobby?.players ?? [];
  $: isHost = lobby !== null && you !== null && lobby.host === you;
  $: canStart = isHost && players.filter((p) => p.connected).length === 4 && !lobby?.started;
  $: rules = lobby?.rules;
  $: seated = players.filter((p) => p.connected).length;
</script>

<Landscape />
<div class="lobby">
  <div class="card paper">
    <header>
      <Seal text="麻雀" size={58} />
      <div>
        <h1 class="serif">Riichi</h1>
        <p class="sub">A table for four</p>
      </div>
    </header>

    {#if alone}
      <p class="alone" role="alert"><b>Friends can't join.</b> This browser doesn't support direct connections. To host, open the site in another browser.</p>
    {:else}
    <div class="share">
      <input readonly value={shareUrl} />
      <button class="btn primary" on:click={copy}>{copied ? 'Copied' : 'Copy link'}</button>
    </div>
    {/if}

    <ul class="seats">
      {#each [0, 1, 2, 3] as i}
        {@const p = players.find((x) => x.seat === i)}
        <li class:me={p && you === i} class:empty={!p}>
          <span class="wk">{WINDS[i]}</span>
          <span class="dot" class:on={p?.connected}></span>
          <span class="nm">{p ? p.name : 'waiting…'}</span>
          {#if p && p.bot}<span class="tag">bot</span>{/if}
          {#if p && lobby?.host === i}<span class="tag">host</span>{/if}
          {#if p && you === i}<span class="tag you">you</span>{/if}
          {#if p && isHost && you !== i && !lobby?.started}
            <button class="kick" aria-label="Remove {p.name}" on:click={() => onKick(i)}>×</button>
          {/if}
          {#if !p && isHost && !lobby?.started}
            <button class="addbot" on:click={onAddBot}>+ bot</button>
          {/if}
        </li>
      {/each}
    </ul>

    {#if rules}
      {#if isHost && !lobby?.started}
        <div class="ruleform">
          <div class="rrow">
            <span class="rlabel">Length</span>
            <div class="seg">
              <button class="segbtn" class:on={rules.length === 'hanchan'} on:click={() => onRules({ length: 'hanchan' })}>Hanchan</button>
              <button class="segbtn" class:on={rules.length === 'tonpuusen'} on:click={() => onRules({ length: 'tonpuusen' })}>East</button>
            </div>
          </div>
          <div class="rrow">
            <span class="rlabel">Red fives</span>
            <div class="seg">
              {#each [0, 1, 2] as n}
                <button class="segbtn" class:on={rules.aka === n} on:click={() => onRules({ aka: n })}>{n}</button>
              {/each}
            </div>
          </div>
          <div class="rrow">
            <span class="rlabel">Learning table</span>
            <div class="seg">
              <button class="segbtn" class:on={!lobby?.coach} on:click={() => onCoach(false)}>Off</button>
              <button class="segbtn" class:on={!!lobby?.coach} on:click={() => onCoach(true)}>On</button>
            </div>
          </div>
          <div class="rrow">
            <span class="rlabel">Clock</span>
            <div class="seg">
              <button class="segbtn" class:on={(lobby?.clock ?? 'normal') === 'normal'} on:click={() => onClock('normal')}>Normal</button>
              <button class="segbtn" class:on={lobby?.clock === 'relaxed'} on:click={() => onClock('relaxed')}>Relaxed</button>
              <button class="segbtn" class:on={lobby?.clock === 'off'} on:click={() => onClock('off')}>Off</button>
            </div>
          </div>
          <div class="rrow">
            <span class="rlabel">Table</span>
            <div class="seg">
              <button class="segbtn" class:on={!lobby?.locked} on:click={() => onLock(false)}>Open</button>
              <button class="segbtn" class:on={!!lobby?.locked} on:click={() => onLock(true)}>Locked</button>
            </div>
          </div>
          <div class="rrow">
            <span class="rlabel">Open tanyao</span>
            <div class="seg">
              <button class="segbtn" class:on={rules.kuitan} on:click={() => onRules({ kuitan: true })}>On</button>
              <button class="segbtn" class:on={!rules.kuitan} on:click={() => onRules({ kuitan: false })}>Off</button>
            </div>
          </div>
        </div>
      {:else}
        <div class="rules">
          <span class="chip">{rules.length === 'hanchan' ? 'Hanchan' : 'East only'}</span>
          <span class="chip">{rules.aka} red five{rules.aka === 1 ? '' : 's'}/suit</span>
          <span class="chip">{rules.kuitan ? 'kuitan' : 'no kuitan'}</span>
          <span class="chip">start {rules.startPoints.toLocaleString()}</span>
          {#if lobby?.clock === 'relaxed'}<span class="chip">relaxed clock</span>{/if}
          {#if lobby?.clock === 'off'}<span class="chip">no clock</span>{/if}
          {#if lobby?.locked}<span class="chip">locked</span>{/if}
          {#if lobby?.coach}<span class="chip">learning table</span>{/if}
        </div>
      {/if}
    {/if}

    <!-- this device only: a small 1–9 / E S W N on each tile -->
    <button class="labels" class:on={$tileLabels} aria-pressed={$tileLabels} on:click={toggleLabels}>
      <Tile kind={1} size={20} /><Tile kind={28} size={20} />
      <span>Tile labels <b>{$tileLabels ? 'on' : 'off'}</b></span>
    </button>

    <button class="btn primary big" class:pin={canStart} disabled={!canStart} on:click={onStart}>
      {#if lobby?.started}In progress…{:else if !lobby}Connecting…{:else if isHost}Start game{:else}Waiting for host…{/if}
    </button>
    {#if !lobby?.started}
      <p class="hint"><b>{seated}</b> / 4 seated</p>
    {/if}
  </div>
</div>

<style>
  .labels {
    display: flex;
    align-items: center;
    gap: 4px;
    /* room between it and Start game below */
    margin: 12px auto 16px;
    padding: 6px 12px;
    border: 1px solid color-mix(in srgb, var(--text) 18%, transparent);
    border-radius: 999px;
    background: none;
    color: var(--muted);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }
  .labels span {
    margin-left: 6px;
  }
  .labels.on {
    border-color: var(--shu);
    color: var(--text);
  }
  .lobby {
    position: relative;
    z-index: 1;
    display: grid;
    place-items: center;
    min-height: 100%;
    padding: 20px;
  }
  @media (max-width: 360px) {
    .lobby {
      padding: 10px;
    }
    .card {
      padding: 18px 14px;
    }
  }
  .card {
    border-radius: 18px;
    padding: 24px;
    width: 100%;
    max-width: 420px;
  }
  header {
    display: flex;
    align-items: center;
    gap: 16px;
    margin: 0 0 20px;
  }
  h1 {
    margin: 0;
    font-size: 30px;
    font-weight: 800;
    line-height: 1.05;
    letter-spacing: 0.5px;
  }
  .sub {
    margin: 2px 0 0;
    color: var(--muted);
    font-size: 13px;
    letter-spacing: 2px;
    text-transform: uppercase;
  }
  .wk {
    font-family: var(--brush);
    font-size: 22px;
    line-height: 1;
    width: 24px;
    text-align: center;
    color: var(--muted);
  }
  .me .wk {
    color: var(--accent);
  }
  .alone {
    margin: 0 0 18px;
    padding: 10px 12px;
    border: 1px solid var(--bad);
    border-radius: 10px;
    font-size: 14px;
    line-height: 1.4;
  }
  .alone b {
    color: var(--bad);
  }
  .share {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 18px;
  }
  .share input {
    flex: 1 1 160px;
    min-width: 0;
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 10px;
    color: var(--text);
    padding: 10px 12px;
    font-size: 13px;
    text-overflow: ellipsis;
  }
  .seats {
    list-style: none;
    margin: 0 0 16px;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .seats li {
    min-width: 0;
    overflow: hidden;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--panel-2);
  }
  .seats li.empty {
    opacity: 0.55;
    border-style: dashed;
  }
  .seats li.me {
    border-color: color-mix(in srgb, var(--accent) 70%, transparent);
    box-shadow: inset 3px 0 0 var(--accent);
  }
  .dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--muted);
  }
  .dot.on {
    background: var(--good);
    box-shadow: 0 0 8px var(--good);
  }
  .nm {
    flex: 1;
    /* any name stays on its row: long or wide ones end in … */
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    line-height: 1.3;
    font-family: var(--serif);
    font-weight: 800;
    font-size: 16px;
  }
  .empty .nm {
    font-family: inherit;
    font-weight: 500;
    font-style: italic;
    font-size: 14px;
  }
  .tag {
    font-size: 11px;
    color: var(--muted);
    background: var(--bg);
    border-radius: 6px;
    padding: 2px 7px;
  }
  .tag.you {
    color: var(--on-accent);
    background: var(--accent);
  }
  .addbot {
    margin-left: auto;
    background: transparent;
    border: 1px solid var(--line);
    color: var(--text);
    border-radius: 999px;
    padding: 4px 11px;
    font-size: 12px;
    font-weight: 600;
  }
  .kick {
    margin-left: 4px;
    width: 30px;
    height: 30px;
    flex: none;
    border: 1px solid var(--line);
    background: transparent;
    color: var(--muted);
    border-radius: 50%;
    font-size: 17px;
    line-height: 1;
    padding: 0;
  }
  .kick:active {
    color: var(--accent);
    border-color: var(--accent);
  }
  .addbot:active {
    transform: translateY(1px);
  }
  .rules {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    margin-bottom: 18px;
  }
  .chip {
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 999px;
    padding: 3px 10px;
    font-size: 12px;
    color: var(--muted);
  }
  .ruleform {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 18px;
  }
  .rrow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .rlabel {
    font-size: 13px;
    color: var(--muted);
  }
  /* inset track with concentric pills — the selected fill nests inside the
     container radius instead of butting square corners against a rounded box */
  .seg {
    display: flex;
    gap: 3px;
    width: min(204px, 58vw);
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 3px;
  }
  .segbtn {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--muted);
    padding: 6px 4px;
    font-size: 13px;
    font-weight: 600;
    border-radius: 7px;
    white-space: nowrap;
    transition: background 0.12s ease, color 0.12s ease;
  }
  .segbtn.on {
    background: var(--text);
    color: var(--bg);
  }
  /* once it can be pressed, it stays in reach on short screens where the card scrolls */
  .big.pin {
    position: sticky;
    bottom: 10px;
    z-index: 2;
  }
  .big {
    width: 100%;
    padding: 15px;
    font-family: var(--serif);
    font-size: 18px;
    font-weight: 800;
  }
  .hint {
    text-align: center;
    color: var(--muted);
    font-size: 12px;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    margin: 12px 0 0;
  }
  .hint b {
    font-family: var(--serif);
    font-size: 15px;
    color: var(--text);
  }
</style>
