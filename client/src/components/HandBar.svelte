<script lang="ts">
  import Tile from './Tile.svelte';
  import { auto, queuedDiscard } from '../lib/auto';
  import { handOrder, orderConcealed, resetOrder, discardArmed } from '../lib/hand';
  import type { PlayerView, Action } from '@mahjong/shared';

  export let view: PlayerView;
  export let onAct: (a: Action) => void;

  let riichiArmed = false;

  $: self = view.seats.find((s) => s.seat === view.you);
  $: hand = self?.hand ?? [];
  $: drawnId = self?.drawnId;
  $: ordered = orderConcealed(hand.filter((t) => t.id !== drawnId), $handOrder);
  $: drawn = hand.find((t) => t.id === drawnId);

  // fixed tile size: scale to a constant 7-per-row grid so tiles never resize
  // as the hand count changes
  const COLS = 7;
  let handW = 0;
  $: tileCount = ordered.length + (drawn ? 1 : 0);
  $: handSize = handW
    ? Math.max(40, Math.min(56, Math.floor((handW - (COLS - 1) * 4 - 20) / COLS)))
    : 46;

  // drag a tile out onto the mat (any direction) to discard it; the tile follows
  // the finger and arms once it clears the hand. drag sideways within the hand to
  // rearrange.
  let handEl: HTMLElement;
  let dragId: number | null = null;
  let dragMoved = false;
  let overMat = false; // lifted clear of the hand → release will discard
  let dx = 0;
  let dy = 0;
  let startX = 0;
  let startY = 0;
  let handTop = 0;

  function pointerDown(e: PointerEvent, id: number) {
    if (!tileEnabled(id)) return;
    dragId = id;
    dragMoved = false;
    overMat = false;
    dx = 0;
    dy = 0;
    startX = e.clientX;
    startY = e.clientY;
    handTop = handEl?.getBoundingClientRect().top ?? 0;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }
  function pointerMove(e: PointerEvent) {
    if (dragId == null) return;
    dx = e.clientX - startX;
    dy = e.clientY - startY;
    if (!dragMoved && Math.hypot(dx, dy) < 7) return;
    dragMoved = true;
    // an upward pull is a discard intent (never reorder); a sideways drag reorders
    const pulling = isMyTurn && dy < 0 && Math.abs(dy) >= Math.abs(dx);
    if (pulling) {
      overMat = e.clientY < handTop + 4; // lifted up out of the hand → onto the mat
      discardArmed.set(overMat);
    } else {
      overMat = false;
      discardArmed.set(false);
      reorderTo(e.clientX, e.clientY);
    }
  }
  function pointerUp() {
    if (dragId != null) {
      if (overMat && isMyTurn) discardTile(dragId);
      else if (!dragMoved && !isMyTurn) queuedDiscard.update((q) => (q === dragId ? null : dragId));
    }
    dragId = null;
    dragMoved = false;
    overMat = false;
    dx = 0;
    dy = 0;
    discardArmed.set(false);
  }
  function discardTile(id: number) {
    if (riichiArmed && riichiTiles.has(id)) {
      onAct({ type: 'discard', seat: view.you, tileId: id, riichi: true });
      riichiArmed = false;
    } else {
      onAct({ type: 'discard', seat: view.you, tileId: id });
    }
  }
  // 2D-aware: drop next to whichever tile the finger is closest to, so dragging
  // between the two rows reorders correctly (not by x alone)
  function reorderTo(clientX: number, clientY: number) {
    if (!handEl || dragId == null) return;
    const els = Array.from(handEl.querySelectorAll<HTMLElement>('[data-tid]'));
    const ids = els.map((el) => Number(el.dataset.tid));
    const from = ids.indexOf(dragId);
    if (from < 0) return;
    let best = -1;
    let bestDist = Infinity;
    for (let i = 0; i < els.length; i++) {
      const r = els[i]!.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const d = Math.hypot(clientX - cx, clientY - cy);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    if (best < 0) return;
    const r = els[best]!.getBoundingClientRect();
    let to = clientX > r.left + r.width / 2 ? best + 1 : best;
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

  // the engine tells us when the hand is shape-complete on an available tile but
  // the win is illegal, so we can say WHY there's no Ron/Tsumo button
  $: blocked = playing ? view.blockedWin : undefined;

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
</script>

<div class="handbar">
  {#if showCalls}
    <!-- pick the exact meld to call -->
    <div class="calls">
      {#each claimActions as a}
        <button class="call {a.type === 'ron' ? 'ron' : ''}" on:click={() => doClaim(a)}>
          <span class="ctiles">
            {#each preview(a) as p}
              <span class="ct" class:taken={p.taken}><Tile kind={p.kind} red={p.red} size={26} /></span>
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

  {#if blocked}
    <div class="blocked" class:furi={blocked.reason === 'furiten'}>
      <span class="bzone"><Tile kind={blocked.tile.kind} red={blocked.tile.red} size={22} /></span>
      <span class="btxt">
        <b>{blocked.reason === 'furiten' ? 'Furiten' : 'No yaku'}</b>
        <small>{blocked.reason === 'furiten'
          ? 'your wait is in your own discards — you can’t ron'
          : `complete hand, but no yaku — can’t ${blocked.tsumo ? 'tsumo' : 'ron'}`}</small>
      </span>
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
    <div class="premove">premove set · tap again to cancel</div>
  {/if}

  <div class="hand" bind:this={handEl} bind:clientWidth={handW}>
    {#each ordered as t (t.id)}
      <div
        class="slot"
        class:premove={$queuedDiscard === t.id}
        class:dragging={dragId === t.id}
        class:armed={dragId === t.id && overMat}
        data-tid={t.id}
        style={dragId === t.id && dragMoved ? `transform:translate(${dx}px,${dy}px)` : ''}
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
        class:dragging={dragId === drawn.id}
        class:armed={dragId === drawn.id && overMat}
        style={dragId === drawn.id && dragMoved ? `transform:translate(${dx}px,${dy}px)` : ''}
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
  /* big, filled, fully-tappable call buttons */
  .call {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 7px;
    min-width: 104px;
    min-height: 86px;
    padding: 12px 16px;
    border: none;
    border-radius: 14px;
    color: #241a05;
    background: linear-gradient(180deg, color-mix(in srgb, var(--gold) 94%, #fff 6%), var(--gold));
    box-shadow: 0 6px 18px color-mix(in srgb, var(--gold) 40%, transparent), inset 0 1px 0 #ffffff6b;
    cursor: pointer;
    transition: transform 0.05s ease, filter 0.1s ease;
  }
  .call:active {
    transform: translateY(1px);
    filter: brightness(0.97);
  }
  .call.ron {
    color: #2a0a07;
    background: linear-gradient(180deg, #ef6a6a, #d8443f);
    box-shadow: 0 6px 18px #d8443f66, inset 0 1px 0 #ffffff55;
  }
  .call.pass {
    position: relative;
    overflow: hidden;
    min-width: 92px;
    color: #cdd9d2;
    background: linear-gradient(180deg, #2b3a33, #1a2520);
    box-shadow: inset 0 0 0 1px #ffffff26, inset 0 1px 0 #ffffff12;
  }
  .plabel {
    font-size: 15px;
    font-weight: 800;
    letter-spacing: 1px;
    text-transform: uppercase;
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
    gap: 3px;
  }
  .ct.taken {
    outline: 2px solid #241a05;
    outline-offset: 1px;
    border-radius: 5px;
  }
  .call.ron .ct.taken {
    outline-color: #2a0a07;
  }
  .clabel {
    font-size: 16px;
    font-weight: 900;
    letter-spacing: 1.5px;
    text-transform: uppercase;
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
  /* "complete hand but can't win" explainer — informational, not a button */
  .blocked {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    padding: 7px 14px 7px 9px;
    border-radius: 12px;
    background: #ffffff10;
    border: 1px solid #ffffff26;
    box-shadow: inset 0 1px 0 #ffffff0d;
  }
  .blocked.furi {
    background: #e5484d1f;
    border-color: #e5484d66;
  }
  .blocked :global(.tile) {
    pointer-events: none;
    opacity: 0.85;
  }
  .btxt {
    display: flex;
    flex-direction: column;
    line-height: 1.15;
  }
  .btxt b {
    font-size: 13px;
    font-weight: 800;
    letter-spacing: 0.3px;
    color: #eef3f0;
  }
  .blocked.furi .btxt b {
    color: #ff9a9c;
  }
  .btxt small {
    font-size: 10.5px;
    color: #ffffff9a;
  }
  .hint {
    font-size: 11px;
    color: #ffffff5a;
    font-weight: 600;
    letter-spacing: 0.2px;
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
    position: relative;
    touch-action: none;
    line-height: 0;
    border-radius: 8px;
    transition: transform 0.08s ease;
  }
  .slot.dragging {
    z-index: 60;
    transition: none; /* follow the finger without lag while dragging */
  }
  /* highlight rings hug the tile's actual shape (drop-shadow follows the alpha),
     so there's no gap between the border and the tile face */
  .slot.armed :global(.tile img) {
    filter: drop-shadow(2px 0 0 var(--accent)) drop-shadow(-2px 0 0 var(--accent))
      drop-shadow(0 2px 0 var(--accent)) drop-shadow(0 -2px 0 var(--accent))
      drop-shadow(0 10px 12px rgba(0, 0, 0, 0.5));
  }
  .slot.premove :global(.tile img) {
    filter: drop-shadow(1.5px 0 0 #4aa3df) drop-shadow(-1.5px 0 0 #4aa3df)
      drop-shadow(0 1.5px 0 #4aa3df) drop-shadow(0 -1.5px 0 #4aa3df);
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
