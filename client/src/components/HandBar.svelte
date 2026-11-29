<script lang="ts">
  import Tile from './Tile.svelte';
  import { auto, queuedDiscard } from '../lib/auto';
  import { handOrder, orderConcealed, resetOrder } from '../lib/hand';
  import type { PlayerView, Action } from '@mahjong/shared';

  export let view: PlayerView;
  export let onAct: (a: Action) => void;

  let riichiArmed = false;

  $: self = view.seats.find((s) => s.seat === view.you);
  $: hand = self?.hand ?? [];
  $: drawnId = self?.drawnId;
  $: ordered = orderConcealed(hand.filter((t) => t.id !== drawnId), $handOrder);
  $: drawn = hand.find((t) => t.id === drawnId);

  // two rows of larger tiles: size so ceil(count/2) fit per row
  let handW = 0;
  $: tileCount = ordered.length + (drawn ? 1 : 0);
  $: perRow = Math.max(1, Math.ceil(tileCount / 2));
  $: handSize = handW
    ? Math.max(38, Math.min(58, Math.floor((handW - (perRow - 1) * 4 - 28) / perRow)))
    : 46;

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

  $: playing = view.phase === 'playing';
  $: inRiichi = self?.riichi ?? false;

  // ---- claim (call) options with concrete tile previews ----
  $: claimTile = view.claim?.tile;
  $: claimActions =
    playing && view.sub === 'claim'
      ? view.legal.filter((a) => a.type === 'chi' || a.type === 'pon' || a.type === 'daiminkan' || a.type === 'ron')
      : [];
  $: canPass = playing && view.sub === 'claim' && view.legal.some((a) => a.type === 'pass');

  // hide the call overlay the instant the player acts, so it never lingers while
  // the result is in flight or others are still deciding
  let claimActed = false;
  $: claimKey = view.sub === 'claim' && view.claim ? `${view.claim.from}:${view.claim.tile.id}` : '';
  let lastClaimKey = '';
  $: if (claimKey !== lastClaimKey) {
    lastClaimKey = claimKey;
    claimActed = false;
  }
  $: showCalls = claimActions.length > 0 && !claimActed;
  function doClaim(a: Action) {
    claimActed = true;
    onAct(a);
  }

  interface PTile { kind: number; red: boolean; taken: boolean; }
  function preview(a: Action): PTile[] {
    const ct = claimTile;
    if (!ct) return [];
    const got = (kind: number, n: number): PTile[] =>
      hand.filter((t) => t.kind === kind).slice(0, n).map((t) => ({ kind: t.kind, red: !!t.red, taken: false }));
    if (a.type === 'chi') {
      // a.tiles are tile KINDS (from the engine's chiOptions), not ids
      const mine = (a.tiles as number[]).map((k) => {
        const t = hand.find((x) => x.kind === k);
        return { kind: k, red: !!t?.red, taken: false };
      });
      return [...mine, { kind: ct.kind, red: !!ct.red, taken: true }].sort((x, y) => x.kind - y.kind);
    }
    if (a.type === 'pon') return [...got(ct.kind, 2), { kind: ct.kind, red: !!ct.red, taken: true }];
    if (a.type === 'daiminkan') return [...got(ct.kind, 3), { kind: ct.kind, red: !!ct.red, taken: true }];
    if (a.type === 'ron') return [{ kind: ct.kind, red: !!ct.red, taken: true }];
    return [];
  }
  const callLabel = (t: string) => (t === 'daiminkan' ? 'Kan' : t === 'ron' ? 'Ron' : t === 'pon' ? 'Pon' : 'Chi');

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
      queuedDiscard.update((q) => (q === id ? null : id));
    }
  }
</script>

<div class="handbar">
  {#if showCalls}
    <!-- pick the exact meld to call -->
    <div class="calls">
      {#each claimActions as a}
        <button class="call {a.type === 'ron' ? 'ron' : ''}" on:click={() => doClaim(a)}>
          <span class="ctiles">
            {#each preview(a) as p}
              <span class="ct" class:taken={p.taken}><Tile kind={p.kind} red={p.red} size={20} /></span>
            {/each}
          </span>
          <span class="clabel">{callLabel(a.type)}</span>
        </button>
      {/each}
      {#if canPass}
        <button class="call pass" on:click={() => doClaim({ type: 'pass', seat: view.you })}>
          <span class="plabel">Pass</span>
          <span class="ptimer"></span>
        </button>
      {/if}
    </div>
  {/if}

  <div class="controls">
    {#if canTsumo}
      <button class="btn win" on:click={() => onAct({ type: 'tsumo', seat: view.you })}>Tsumo</button>
    {/if}
    {#if isMyTurn && canRiichi && !inRiichi}
      <button class="btn rii" class:armed={riichiArmed} on:click={() => (riichiArmed = !riichiArmed)}>
        {riichiArmed ? 'pick a tile ▸' : 'Riichi'}
      </button>
    {/if}
    {#each ankanKinds as k}
      <button class="btn call kan" on:click={() => onAct({ type: 'ankan', seat: view.you, kind: k })}>
        <Tile kind={k} size={18} /> Kan
      </button>
    {/each}
    {#each kakanKinds as k}
      <button class="btn call kan" on:click={() => onAct({ type: 'kakan', seat: view.you, kind: k })}>
        <Tile kind={k} size={18} /> Kan
      </button>
    {/each}

    <div class="autos">
      <button class="achip" class:on={$auto.win} on:click={() => auto.update((a) => ({ ...a, win: !a.win }))}>win</button>
      <button class="achip" class:on={$auto.passCalls} on:click={() => auto.update((a) => ({ ...a, passCalls: !a.passCalls }))}>pass</button>
      <button class="achip" class:on={$auto.tsumogiri} on:click={() => auto.update((a) => ({ ...a, tsumogiri: !a.tsumogiri }))}>auto</button>
      {#if $handOrder}<button class="achip" on:click={resetOrder}>↕ sort</button>{/if}
    </div>
  </div>

  {#if $queuedDiscard != null}
    <div class="premove">premove set · tap the tile again to cancel</div>
  {/if}

  <div class="hand" bind:this={handEl} bind:clientWidth={handW}>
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
    gap: 7px;
    padding: 6px 8px calc(8px + env(safe-area-inset-bottom));
  }
  .controls {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    min-height: 0;
  }
  /* floating call prompt — sits just above the hand, clear of the mat/hub */
  .calls {
    position: fixed;
    left: 50%;
    bottom: 236px;
    transform: translateX(-50%);
    z-index: 46;
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    justify-content: center;
    align-items: stretch;
    padding: 12px 14px;
    background: linear-gradient(180deg, #1b2621f6, #0d1512fa);
    border: 1px solid #ffffff22;
    border-radius: 16px;
    box-shadow: 0 18px 44px #000c, inset 0 1px 0 #ffffff1a;
    backdrop-filter: blur(8px);
    animation: callpop 0.18s cubic-bezier(0.2, 1.2, 0.3, 1) both;
  }
  @keyframes callpop {
    from { transform: translateX(-50%) scale(0.92); opacity: 0; }
    to { transform: translateX(-50%) scale(1); opacity: 1; }
  }
  /* tiles inside call/kan buttons are decoration — never let them eat the tap */
  .call :global(.tile),
  .kan :global(.tile) {
    pointer-events: none;
  }
  .call {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    background: var(--panel-2);
    border: 1px solid var(--warn);
    border-radius: 12px;
    padding: 6px 10px 4px;
    color: var(--text);
  }
  .call.ron {
    border-color: var(--bad);
  }
  .call.pass {
    position: relative;
    overflow: hidden;
    justify-content: center;
    border-color: var(--line);
    color: var(--muted);
    font-weight: 700;
    padding: 0 20px;
  }
  .plabel {
    font-size: 13px;
    letter-spacing: 0.3px;
  }
  /* the claim timer: a bar that depletes over the auto-pass window */
  .ptimer {
    position: absolute;
    left: 0;
    bottom: 0;
    height: 3px;
    width: 100%;
    background: var(--warn);
    transform-origin: left center;
    animation: deplete 8s linear forwards;
  }
  @keyframes deplete {
    from { transform: scaleX(1); }
    to { transform: scaleX(0); }
  }
  .ctiles {
    display: flex;
    gap: 2px;
  }
  .ct.taken {
    outline: 2px solid var(--warn);
    outline-offset: 1px;
    border-radius: 4px;
  }
  .call.ron .ct.taken {
    outline-color: var(--bad);
  }
  .clabel {
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 0.3px;
  }
  .kan {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  /* riichi: the available action is the loud, filled one */
  .rii {
    background: linear-gradient(180deg, color-mix(in srgb, var(--gold) 92%, #fff 8%), var(--gold));
    border-color: transparent;
    color: #241a05;
    letter-spacing: 0.3px;
    box-shadow: 0 2px 12px color-mix(in srgb, var(--gold) 38%, transparent), inset 0 1px 0 #ffffff55;
  }
  .rii.armed {
    background: linear-gradient(180deg, var(--accent), var(--accent-deep));
    color: #04231a;
    box-shadow: 0 2px 12px color-mix(in srgb, var(--accent) 40%, transparent), inset 0 1px 0 #ffffff40;
  }
  .autos {
    display: inline-flex;
    gap: 6px;
  }
  .achip {
    border: 1px solid #ffffff2b;
    background: #0c1a1699;
    color: #cdd9d2;
    border-radius: 999px;
    padding: 6px 13px;
    font-size: 11px;
    font-weight: 700;
    text-transform: lowercase;
  }
  .achip.on {
    background: var(--accent);
    border-color: transparent;
    color: #042018;
  }
  .premove {
    font-size: 11px;
    color: #4aa3df;
    font-weight: 600;
  }
  .hand {
    display: flex;
    gap: 4px;
    align-items: flex-end;
    justify-content: center;
    flex-wrap: wrap;
    width: 100%;
    row-gap: 6px;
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
  .slot.premove :global(.tile) {
    outline: 2px solid #4aa3df;
    outline-offset: 1px;
    border-radius: 8px;
  }
  .drawn {
    margin-left: 10px;
    position: relative;
  }
  .drawn::before {
    content: '';
    position: absolute;
    left: -7px;
    top: 14%;
    bottom: 14%;
    width: 3px;
    border-radius: 3px;
    background: var(--accent);
  }
</style>
