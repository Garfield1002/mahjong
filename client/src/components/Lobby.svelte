<script lang="ts">
  import type { LobbyState } from '@mahjong/shared';

  export let lobby: LobbyState | null;
  export let you: number | null;
  export let shareUrl: string;
  export let onStart: () => void;
  export let onRules: (r: Record<string, unknown>) => void = () => {};
  export let onAddBot: () => void = () => {};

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
</script>

<div class="lobby">
  <div class="card">
    <h1>Riichi table</h1>
    <p class="sub">Share the link. The game starts when four players are in.</p>

    <div class="share">
      <input readonly value={shareUrl} />
      <button class="btn primary" on:click={copy}>{copied ? 'Copied' : 'Copy link'}</button>
    </div>

    <ul class="seats">
      {#each [0, 1, 2, 3] as i}
        {@const p = players.find((x) => x.seat === i)}
        <li class:me={p && you === i} class:empty={!p}>
          <span class="dot" class:on={p?.connected}></span>
          <span class="nm">{p ? p.name : 'waiting…'}</span>
          {#if p && p.bot}<span class="tag">bot</span>{/if}
          {#if p && lobby?.host === i}<span class="tag">host</span>{/if}
          {#if p && you === i}<span class="tag you">you</span>{/if}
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
        </div>
      {/if}
    {/if}

    <button class="btn primary big" disabled={!canStart} on:click={onStart}>
      {#if lobby?.started}In progress…{:else if isHost}Start game{:else}Waiting for host…{/if}
    </button>
    {#if !canStart && isHost && !lobby?.started}
      <p class="hint">Need 4 connected players to start.</p>
    {/if}
  </div>
</div>

<style>
  .lobby {
    display: grid;
    place-items: center;
    height: 100%;
    padding: 20px;
  }
  .card {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 18px;
    padding: 24px;
    width: 100%;
    max-width: 420px;
    box-shadow: 0 16px 50px #0006;
  }
  h1 {
    margin: 0 0 4px;
    font-size: 22px;
  }
  .sub {
    margin: 0 0 16px;
    color: var(--muted);
    font-size: 14px;
  }
  .share {
    display: flex;
    gap: 8px;
    margin-bottom: 18px;
  }
  .share input {
    flex: 1;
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
    border-color: var(--accent);
  }
  .dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--muted);
  }
  .dot.on {
    background: var(--accent);
    box-shadow: 0 0 8px var(--accent);
  }
  .nm {
    flex: 1;
    font-weight: 600;
  }
  .tag {
    font-size: 11px;
    color: var(--muted);
    background: var(--bg);
    border-radius: 6px;
    padding: 2px 7px;
  }
  .tag.you {
    color: var(--accent);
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
    width: 168px;
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 3px;
  }
  .segbtn {
    flex: 1;
    border: 0;
    background: transparent;
    color: var(--muted);
    padding: 6px 10px;
    font-size: 13px;
    font-weight: 600;
    border-radius: 7px;
    transition: background 0.12s ease, color 0.12s ease;
  }
  .segbtn.on {
    background: var(--accent);
    color: #042018;
  }
  .big {
    width: 100%;
    padding: 14px;
    font-size: 16px;
  }
  .hint {
    text-align: center;
    color: var(--muted);
    font-size: 13px;
    margin: 10px 0 0;
  }
</style>
