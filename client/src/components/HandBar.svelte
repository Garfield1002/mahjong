<script lang="ts">
  import Tile from './Tile.svelte';
  import type { PlayerView, Action } from '@mahjong/shared';

  export let view: PlayerView;
  export let onAct: (a: Action) => void;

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

  function tileEnabled(id: number): boolean {
    if (!isMyTurn) return false;
    if (riichiArmed) return riichiTiles.has(id);
    return true;
  }
  function discard(id: number) {
    if (!tileEnabled(id)) return;
    if (riichiArmed && riichiTiles.has(id)) onAct({ type: 'discard', seat: view.you, tileId: id, riichi: true });
    else onAct({ type: 'discard', seat: view.you, tileId: id });
    riichiArmed = false;
  }
</script>

<div class="handbar">
  <div class="actions">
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
      <button class="btn" class:primary={riichiArmed} on:click={() => (riichiArmed = !riichiArmed)}>
        {riichiArmed ? 'Riichi ✓ pick tile' : 'Riichi'}
      </button>
    {/if}
    {#each ankanKinds as k}
      <button class="btn call" on:click={() => onAct({ type: 'ankan', seat: view.you, kind: k })}>Ankan</button>
    {/each}
    {#each kakanKinds as k}
      <button class="btn call" on:click={() => onAct({ type: 'kakan', seat: view.you, kind: k })}>Kakan</button>
    {/each}
  </div>

  <div class="hand">
    {#each ordered as t (t.id)}
      <Tile kind={t.kind} red={t.red} size={46} clickable={tileEnabled(t.id)} on:click={() => discard(t.id)} />
    {/each}
    {#if drawn}
      <div class="drawn">
        <Tile kind={drawn.kind} red={drawn.red} size={46} clickable={tileEnabled(drawn.id)} on:click={() => discard(drawn.id)} />
      </div>
    {/if}
  </div>
</div>

<style>
  .handbar {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 8px 10px calc(10px + env(safe-area-inset-bottom));
  }
  .actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    justify-content: center;
    min-height: 0;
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
    margin-left: 14px;
  }
</style>
