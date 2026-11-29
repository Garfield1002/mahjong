<script lang="ts">
  import Tile from './Tile.svelte';
  import { auto, queuedDiscard } from '../lib/auto';
  import { uiScale } from '../lib/ui';
  import type { PlayerView, Action } from '@mahjong/shared';

  export let view: PlayerView;
  export let onAct: (a: Action) => void;

  // cap the hand scale so all 14 tiles stay on one row on wider screens
  $: handSize = Math.round(46 * Math.min($uiScale, 1.12));

  let riichiArmed = false;

  $: self = view.seats.find((s) => s.seat === view.you);
  $: hand = self?.hand ?? [];
  $: drawnId = self?.drawnId;
  $: ordered = [...hand].filter((t) => t.id !== drawnId).sort((a, b) => a.kind - b.kind);
  $: drawn = hand.find((t) => t.id === drawnId);

  $: isMyTurn = view.sub === 'action' && view.turn === view.you;
  $: canTsumo = view.legal.some((a) => a.type === 'tsumo');
  $: riichiTiles = new Set(
    view.legal.filter((a) => a.type === 'discard' && a.riichi).map((a: any) => a.tileId),
  );
  $: canRiichi = riichiTiles.size > 0;
  $: ankanKinds = view.legal.filter((a) => a.type === 'ankan').map((a: any) => a.kind);
  $: kakanKinds = view.legal.filter((a) => a.type === 'kakan').map((a: any) => a.kind);

  $: claim = view.claim;
  $: chiOptions = view.legal.filter((a) => a.type === 'chi');
  $: inRiichi = self?.riichi ?? false;

  $: playing = view.phase === 'playing';

  function tileEnabled(id: number): boolean {
    if (!playing) return false;
    if (isMyTurn && riichiArmed) return riichiTiles.has(id);
    return true; // tappable to discard (your turn) or to queue (others' turn)
  }
  function tapTile(id: number) {
    if (!tileEnabled(id)) return;
    if (isMyTurn) {
      if (riichiArmed && riichiTiles.has(id)) onAct({ type: 'discard', seat: view.you, tileId: id, riichi: true });
      else onAct({ type: 'discard', seat: view.you, tileId: id });
      riichiArmed = false;
    } else {
      // queue (toggle) a discard for when it becomes your turn
      queuedDiscard.update((q) => (q === id ? null : id));
    }
  }
</script>

<div class="handbar">
  <div class="controls">
    {#if canTsumo}
      <button class="btn win" on:click={() => onAct({ type: 'tsumo', seat: view.you })}>Tsumo</button>
    {/if}
    {#if claim}
      {#if claim.kinds.includes('ron')}
        <button class="btn win" on:click={() => onAct({ type: 'ron', seat: view.you })}>Ron</button>
      {/if}
      {#if claim.kinds.includes('pon')}
        <button class="btn call" on:click={() => onAct({ type: 'pon', seat: view.you })}>Pon</button>
      {/if}
      {#if claim.kinds.includes('daiminkan')}
        <button class="btn call" on:click={() => onAct({ type: 'daiminkan', seat: view.you })}>Kan</button>
      {/if}
      {#each chiOptions as c}
        <button class="btn call" on:click={() => onAct(c)}>Chi</button>
      {/each}
      <button class="btn" on:click={() => onAct({ type: 'pass', seat: view.you })}>Pass</button>
    {/if}
    {#if isMyTurn && canRiichi && !inRiichi}
      <button class="btn {riichiArmed ? 'primary' : 'call'}" on:click={() => (riichiArmed = !riichiArmed)}>
        {riichiArmed ? 'Riichi ✓ pick tile' : 'Riichi'}
      </button>
    {/if}
    {#each ankanKinds as k}
      <button class="btn call" on:click={() => onAct({ type: 'ankan', seat: view.you, kind: k })}>Ankan</button>
    {/each}
    {#each kakanKinds as k}
      <button class="btn call" on:click={() => onAct({ type: 'kakan', seat: view.you, kind: k })}>Kakan</button>
    {/each}
    <span class="sep"></span>
    <button class="achip" class:on={$auto.win} on:click={() => auto.update((a) => ({ ...a, win: !a.win }))}>Auto-win</button>
    <button class="achip" class:on={$auto.passCalls} on:click={() => auto.update((a) => ({ ...a, passCalls: !a.passCalls }))}>Auto-pass</button>
    <button class="achip" class:on={$auto.tsumogiri} on:click={() => auto.update((a) => ({ ...a, tsumogiri: !a.tsumogiri }))}>Auto-kiri</button>
    {#if $queuedDiscard != null}<span class="queued">queued ✓</span>{/if}
  </div>

  <div class="hand">
    {#each ordered as t (t.id)}
      <Tile kind={t.kind} red={t.red} size={handSize} clickable={tileEnabled(t.id)} selected={$queuedDiscard === t.id} on:click={() => tapTile(t.id)} />
    {/each}
    {#if drawn}
      <div class="drawn">
        <Tile kind={drawn.kind} red={drawn.red} size={handSize} clickable={tileEnabled(drawn.id)} selected={$queuedDiscard === drawn.id} on:click={() => tapTile(drawn.id)} />
      </div>
    {/if}
  </div>
</div>

<style>
  .handbar {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 6px 10px calc(8px + env(safe-area-inset-bottom));
  }
  .controls {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    min-height: 0;
  }
  .sep {
    width: 1px;
    align-self: stretch;
    background: var(--line);
    margin: 2px 2px;
  }
  .hand {
    display: flex;
    gap: 3px;
    align-items: flex-end;
    justify-content: center;
    flex-wrap: wrap;
    max-width: 100%;
  }
  .drawn {
    margin-left: 16px;
    position: relative;
  }
  .drawn::before {
    content: '';
    position: absolute;
    left: -9px;
    top: 12%;
    bottom: 12%;
    width: 3px;
    border-radius: 3px;
    background: var(--accent);
  }
  .achip {
    border: 1px solid var(--muted);
    background: transparent;
    color: var(--text);
    border-radius: 999px;
    padding: 7px 11px;
    font-size: 12px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .achip::before {
    content: '';
    width: 10px;
    height: 10px;
    border-radius: 3px;
    border: 1.5px solid var(--muted);
    background: transparent;
  }
  .achip.on {
    background: var(--accent);
    border-color: transparent;
    color: #042018;
  }
  .achip.on::before {
    background: #042018;
    border-color: #042018;
  }
  .queued {
    font-size: 12px;
    color: var(--warn);
    font-weight: 600;
  }
</style>
