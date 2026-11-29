<script lang="ts">
  import Tile from './Tile.svelte';
  import { auto, queuedDiscard } from '../lib/auto';
  import { handOrder, orderConcealed, resetOrder } from '../lib/hand';
  import { uiScale } from '../lib/ui';
  import { face } from '../lib/tiles';
  import type { PlayerView, Action } from '@mahjong/shared';

  export let view: PlayerView;
  export let onAct: (a: Action) => void;

  // cap the hand scale so all 14 tiles stay on one row on wider screens
  $: handSize = Math.round(46 * Math.min($uiScale, 1.12));

  let riichiArmed = false;

  $: self = view.seats.find((s) => s.seat === view.you);
  $: hand = self?.hand ?? [];
  $: drawnId = self?.drawnId;
  $: ordered = orderConcealed(hand.filter((t) => t.id !== drawnId), $handOrder);
  $: drawn = hand.find((t) => t.id === drawnId);

  // drag-to-rearrange (and tap-to-act / tap-to-premove)
  let handEl: HTMLElement;
  let dragId: number | null = null;
  let dragMoved = false;
  let startX = 0;

  function pointerDown(e: PointerEvent, id: number) {
    if (!tileEnabled(id)) return;
    dragId = id;
    dragMoved = false;
    startX = e.clientX;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }
  function pointerMove(e: PointerEvent) {
    if (dragId == null) return;
    if (!dragMoved && Math.abs(e.clientX - startX) < 8) return;
    dragMoved = true;
    reorderTo(e.clientX);
  }
  function pointerUp() {
    if (dragId != null && !dragMoved) tapTile(dragId);
    dragId = null;
    dragMoved = false;
  }
  function reorderTo(clientX: number) {
    if (!handEl || dragId == null) return;
    const els = Array.from(handEl.querySelectorAll<HTMLElement>('[data-tid]'));
    const ids = els.map((el) => Number(el.dataset.tid));
    const from = ids.indexOf(dragId);
    if (from < 0) return;
    let to = els.length;
    for (let i = 0; i < els.length; i++) {
      const r = els[i]!.getBoundingClientRect();
      if (clientX < r.left + r.width / 2) {
        to = i;
        break;
      }
    }
    if (to > from) to--;
    if (to === from || to < 0 || to >= ids.length) return;
    const arr = [...ids];
    const [m] = arr.splice(from, 1);
    arr.splice(to, 0, m!);
    handOrder.set(arr);
  }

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
  $: premoveTile = hand.find((t) => t.id === $queuedDiscard);
  $: premoveName = premoveTile ? `${face(premoveTile.kind).main}${face(premoveTile.kind).sub}` : '';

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
    <div class="autogroup">
      <button class="achip" class:on={$auto.win} on:click={() => auto.update((a) => ({ ...a, win: !a.win }))}>Auto-win</button>
      <button class="achip" class:on={$auto.passCalls} on:click={() => auto.update((a) => ({ ...a, passCalls: !a.passCalls }))}>Auto-pass</button>
      <button class="achip" class:on={$auto.tsumogiri} on:click={() => auto.update((a) => ({ ...a, tsumogiri: !a.tsumogiri }))}>Auto-discard</button>
    </div>
  </div>

  {#if $queuedDiscard != null || $handOrder}
    <div class="status">
      {#if $queuedDiscard != null}
        <span class="premove-tag">⟲ Premove{premoveName ? ` ${premoveName}` : ''} — fires on your turn · tap it to cancel</span>
      {/if}
      {#if $handOrder}
        <button class="linkbtn" on:click={resetOrder}>↕ Auto-sort</button>
      {/if}
    </div>
  {/if}

  <div class="handhint">drag to rearrange · tap to discard</div>

  <div class="hand" bind:this={handEl}>
    {#each ordered as t (t.id)}
      <div
        class="slot"
        class:premove={$queuedDiscard === t.id}
        class:dragging={dragId === t.id}
        data-tid={t.id}
        on:pointerdown={(e) => pointerDown(e, t.id)}
        on:pointermove={pointerMove}
        on:pointerup={pointerUp}
        on:pointercancel={pointerUp}
      >
        <Tile kind={t.kind} red={t.red} size={handSize} clickable={tileEnabled(t.id)} selected={$queuedDiscard === t.id} />
      </div>
    {/each}
    {#if drawn}
      <div
        class="slot drawn"
        class:premove={$queuedDiscard === drawn.id}
        on:pointerdown={(e) => pointerDown(e, drawn.id)}
        on:pointermove={pointerMove}
        on:pointerup={pointerUp}
        on:pointercancel={pointerUp}
      >
        <Tile kind={drawn.kind} red={drawn.red} size={handSize} clickable={tileEnabled(drawn.id)} selected={$queuedDiscard === drawn.id} />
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
  /* the divider only makes sense when the action button and the auto-group sit
     on one line; on narrow screens the group wraps, so hide the dangling pipe */
  .sep {
    display: none;
  }
  @media (min-width: 680px) {
    .sep {
      display: block;
      width: 1px;
      align-self: stretch;
      background: var(--line);
      margin: 2px 2px;
    }
  }
  .hand {
    display: flex;
    gap: 3px;
    align-items: flex-end;
    justify-content: center;
    flex-wrap: wrap;
    max-width: 100%;
  }
  .slot {
    touch-action: none;
    line-height: 0;
    border-radius: 8px;
    transition: transform 0.08s ease;
  }
  .slot.dragging {
    transform: translateY(-6px) scale(1.04);
    z-index: 5;
  }
  .slot.premove {
    outline: 2px solid #4aa3df;
    outline-offset: 1px;
    border-radius: 8px;
  }
  .autogroup {
    display: inline-flex;
    gap: 8px;
    flex-wrap: nowrap;
  }
  .status {
    display: flex;
    gap: 10px;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
  }
  .premove-tag {
    color: #4aa3df;
    font-size: 12px;
    font-weight: 600;
  }
  .linkbtn {
    background: transparent;
    border: 1px solid var(--line);
    color: var(--text);
    border-radius: 999px;
    padding: 5px 12px;
    font-size: 12px;
    font-weight: 600;
  }
  .handhint {
    font-size: 11px;
    color: var(--muted);
    opacity: 0.65;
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
  /* one affordance for on/off: outlined pill = off, filled accent = on.
     (the old inner checkbox became a dark square on green when active, which
     read as an empty/indeterminate box — the opposite of "checked".) */
  .achip {
    border: 1px solid var(--line);
    background: transparent;
    color: var(--muted);
    border-radius: 999px;
    padding: 7px 13px;
    font-size: 12px;
    font-weight: 600;
  }
  .achip.on {
    background: var(--accent);
    border-color: transparent;
    color: #042018;
  }
</style>
