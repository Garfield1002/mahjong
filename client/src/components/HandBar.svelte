<script lang="ts">
  import { flip } from 'svelte/animate';
  import Tile from './Tile.svelte';
  import { auto, queuedDiscard } from '../lib/auto';
  import { handOrder, orderConcealed, resetOrder, discardArmed } from '../lib/hand';
  import {
    groups, activeGroup, blockedDiscard, justJoined, arrange, intentOf, liveInfo, worthOf, packRows,
    tapTile, holdTile, closeGroup, toggleArmed, dissolve, syncGroups, spotKind, type Group,
  } from '../lib/groups';
  import type { PlayerView, Action } from '@mahjong/shared';
  import type { TileView } from '@mahjong/engine';

  export let view: PlayerView;
  export let onAct: (a: Action) => void;

  let riichiArmed = false;

  $: self = view.seats.find((s) => s.seat === view.you);
  $: hand = self?.hand ?? [];
  $: drawnId = self?.drawnId;
  $: drawn = hand.find((t) => t.id === drawnId);

  // keep groups in step with the hand (idempotent; the live game also does this
  // from the auto layer before reacting)
  $: syncGroups(view);

  // ---- groups: grouped tiles sit together; a drawn tile that joined a group
  // leaves the drawn slot and slides into it ----
  $: groupOf = new Map<number, Group>($groups.flatMap((g) => g.tiles.map((id) => [id, g] as [number, Group])));
  $: drawnLoose = !!drawn && !groupOf.has(drawn.id);
  $: ordered = arrange(
    orderConcealed(hand.filter((t) => t.id !== drawnId || !drawnLoose), $handOrder),
    $groups,
  );
  // rows of 7 that never split a group; explicit row breaks so flex-wrap never decides
  $: rows = packRows(ordered, $groups, COLS, drawnLoose ? drawn : undefined);
  type Cell = (TileView & { br?: false; g?: Group; s?: boolean; e?: boolean }) | { br: true; id: string };
  $: cells = rows.flatMap((row, ri) => [
    ...(ri > 0 ? [{ br: true as const, id: `br${ri}` }] : []),
    ...row.map((t, i) => {
      const g = groupOf.get(t.id);
      return { ...t, g, s: !!g && groupOf.get(row[i - 1]?.id ?? -1) !== g, e: !!g && groupOf.get(row[i + 1]?.id ?? -1) !== g };
    }),
  ]) as Cell[];
  // the hand always reserves two rows, so the tray never changes height
  $: tileH = Math.round(handSize * (4 / 3));
  $: handMinH = Math.max(rows.length, 2) * tileH + 11 + 6;

  // the chips list groups in the order they appear in the hand
  $: kindOf = new Map(hand.map((t) => [t.id, t.kind]));
  $: seatWind = 27 + ((view.you - view.dealer + 4) % 4);
  $: chips = [...new Set(rows.flat().map((t) => groupOf.get(t.id)).filter((g): g is Group => !!g))].map((g) => {
    const kinds = g.tiles.map((id) => kindOf.get(id)!).filter((k) => k !== undefined);
    const it = intentOf(kinds);
    const live = it.wants.length ? liveInfo(view, it.wants) : [];
    const worth = worthOf(kinds, seatWind, view.roundWind);
    return { g, kinds, it, live, worth, anyLeft: live.some((l) => l.left > 0) };
  });
  const pct = (x: number) => (x <= 0 ? '0%' : x < 0.01 ? '<1%' : `${Math.round(x * 100)}%`);
  // 4 pips per wanted tile: yours · seen in melds/indicators · discarded · still live
  const pips = (l: { mine: number; other: number; discarded: number; left: number }) => [
    ...Array(Math.min(4, l.mine)).fill('mine'),
    ...Array(l.other).fill('other'),
    ...Array(l.discarded).fill('gone'),
    ...Array(l.left).fill('live'),
  ].slice(0, 4);

  // FLIP-slide tiles into their new slots, except the one under the finger
  function slide(node: Element, fromTo: { from: DOMRect; to: DOMRect }) {
    if (node.classList.contains('dragging')) return { duration: 0 };
    return flip(node, fromTo, { duration: 240 });
  }

  // tapping anywhere outside the hand / chips finishes editing and clears the spotlight
  function outside(e: PointerEvent) {
    const el = e.target as HTMLElement;
    if (el.closest?.('.hand .slot') || el.closest?.('.strip')) return;
    spotKind.set(null);
    if ($activeGroup != null) closeGroup();
  }
  $: if (view.phase !== 'playing' && $spotKind != null) spotKind.set(null);

  // a plain tap: light up every visible copy of this tile on the mat (tap again
  // to clear). While a group is open, the tap also toggles the tile in/out of it.
  function tap(id: number) {
    const kind = kindOf.get(id);
    if ($activeGroup != null) {
      tapTile(id);
      spotKind.set(kind ?? null);
    } else {
      spotKind.update((k) => (k === kind ? null : kind ?? null));
    }
  }

  // long-press opens the tile's group (or starts one)
  const HOLD_MS = 380;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let held = false;
  let holdingId: number | null = null;
  function startHold(id: number) {
    held = false;
    holdingId = id;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      held = true;
      holdingId = null;
      navigator.vibrate?.(12);
      holdTile(id);
      spotKind.set(kindOf.get(id) ?? null);
    }, HOLD_MS);
  }
  function stopHold() {
    clearTimeout(holdTimer);
    holdingId = null;
  }

  let blockTimer: ReturnType<typeof setTimeout> | undefined;
  function refuse(id: number) {
    blockedDiscard.set(id);
    clearTimeout(blockTimer);
    blockTimer = setTimeout(() => blockedDiscard.set(null), 1600);
  }
  let joinTimer: ReturnType<typeof setTimeout> | undefined;
  $: if ($justJoined != null) {
    clearTimeout(joinTimer);
    joinTimer = setTimeout(() => justJoined.set(null), 900);
  }

  // fixed tile size: scale to a constant 7-per-row grid so tiles never resize
  // as the hand count changes
  const COLS = 7;
  let handW = 0;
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
    startHold(id);
  }
  function pointerMove(e: PointerEvent) {
    if (dragId == null || held) return;
    dx = e.clientX - startX;
    dy = e.clientY - startY;
    if (!dragMoved && Math.hypot(dx, dy) < 7) return;
    dragMoved = true;
    stopHold();
    // an upward pull is a discard intent (never reorder); a sideways drag reorders.
    // On others' turns the same pull queues a premove.
    const pulling = dy < 0 && Math.abs(dy) >= Math.abs(dx);
    if (pulling && groupOf.has(dragId)) {
      // grouped tiles are kept: it stretches a little, then refuses to leave
      overMat = false;
      discardArmed.set(false);
      dx *= 0.25;
      dy = Math.max(dy * 0.25, -18);
    } else if (pulling) {
      overMat = e.clientY < handTop + 4; // lifted up out of the hand → onto the mat
      discardArmed.set(overMat && isMyTurn);
    } else {
      overMat = false;
      discardArmed.set(false);
      reorderTo(e.clientX, e.clientY);
    }
  }
  function pointerUp() {
    stopHold();
    if (dragId != null && held) {
      // the long-press already opened the group; the release does nothing more
    } else if (dragId != null) {
      const id = dragId;
      if (!dragMoved) tap(id);
      else if (groupOf.has(id) && dy < -6) refuse(id);
      else if (overMat && isMyTurn) discardTile(id);
      else if (overMat) queuedDiscard.update((q) => (q === id ? null : id));
    }
    dragId = null;
    dragMoved = false;
    held = false;
    overMat = false;
    dx = 0;
    dy = 0;
    discardArmed.set(false);
  }
  function pointerCancel() {
    dragMoved = true; // a cancelled gesture is never a tap…
    overMat = false; // …nor a discard
    dy = 0;
    pointerUp();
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

  <!-- transient hints float over the bottom of the mat: they never take tray space -->
  {#if $blockedDiscard != null}
    <div class="toast warn">grouped tiles are kept — hold it, then tap it to free it</div>
  {:else if $activeGroup != null}
    <div class="toast">tap tiles to add or remove · tap outside to finish</div>
  {:else if $queuedDiscard != null}
    <div class="toast premove">premove set · pull it out again to cancel</div>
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

  <!-- the info strip: one fixed-height line (scrolls sideways) for everything that
       comes and goes — the no-yaku banner and one chip per group -->
  <div class="strip">
    {#if blocked}
      <div class="blocked" class:furi={blocked.reason === 'furiten'}>
        <span class="bzone"><Tile kind={blocked.tile.kind} red={blocked.tile.red} size={20} /></span>
        <span class="btxt">
          <b>{blocked.reason === 'furiten' ? 'Furiten' : 'No yaku'}</b>
          <small>{blocked.reason === 'furiten'
            ? 'your wait is in your own discards — you can’t ron'
            : `complete hand, but no yaku — can’t ${blocked.tsumo ? 'tsumo' : 'ron'}`}</small>
        </span>
      </div>
    {/if}
    {#each chips as c (c.g.id)}
      <div class="gchip" class:active={$activeGroup === c.g.id} style="--gc:{c.g.color}">
        {#if c.it.complete}
          <span class="done">✓ {c.worth?.label ?? 'set'}</span>
          {#if c.worth}
            <span class="fu">{c.worth.fu} fu</span>
            {#if c.worth.yakuhai}<span class="fu yaku">yakuhai</span>{/if}
          {/if}
        {:else if c.live.length}
          {#each c.live as l}
            <span class="want" class:dead={l.left === 0}>
              <Tile kind={l.kind} size={19} />
              <span class="wtxt">
                <span class="pips">{#each pips(l) as pp}<i class={pp}></i>{/each}</span>
                <b>{l.left === 0 ? 'dead' : `${l.left} left · ${pct(l.drawOdds)}`}</b>
              </span>
            </span>
          {/each}
          {#if c.worth}<span class="fu">+{c.worth.fu} fu</span>{/if}
          {#if c.it.call && c.anyLeft && !inRiichi}
            <button class="arm" class:on={c.g.armed} on:click={() => toggleArmed(c.g.id)}
              title={c.it.call === 'chi' ? 'chi only takes from the player on your left' : ''}>
              {c.g.armed ? `${c.it.call} ●` : `${c.it.call}?`}
            </button>
          {/if}
        {:else}
          <span class="noread">{c.kinds.length === 1 ? 'tap tiles to add' : 'grouped'}</span>
        {/if}
        {#if $activeGroup === c.g.id}
          <button class="ungroup" aria-label="ungroup" on:click={() => dissolve(c.g.id)}>✕</button>
        {/if}
      </div>
    {/each}
    {#if !blocked && !chips.length && playing}
      <span class="idle">tap a tile to find it on the mat · hold to group</span>
    {/if}
  </div>

  <div class="hand" class:editing={$activeGroup != null} style="min-height:{handMinH}px" bind:this={handEl} bind:clientWidth={handW}>
    {#each cells as t (t.id)}
      <div
        class={t.br ? 'br' : 'slot'}
        class:drawn={!t.br && drawnLoose && t.id === drawnId}
        class:g={!t.br && !!t.g}
        class:gs={!t.br && t.s}
        class:ge={!t.br && t.e}
        class:gact={!t.br && !!t.g && t.g.id === $activeGroup}
        class:holding={holdingId === t.id}
        class:spotted={!t.br && t.kind === $spotKind}
        class:joined={$justJoined === t.id}
        class:shake={$blockedDiscard === t.id}
        class:premove={$queuedDiscard === t.id}
        class:dragging={dragId === t.id}
        class:armed={dragId === t.id && overMat && isMyTurn}
        data-tid={t.br ? undefined : t.id}
        style="{!t.br && t.g ? `--gc:${t.g.color};` : ''}{dragId === t.id && dragMoved ? `transform:translate(${dx}px,${dy}px)` : ''}"
        animate:slide
        on:pointerdown={(ev) => !t.br && pointerDown(ev, t.id)}
        on:pointermove={pointerMove}
        on:pointerup={pointerUp}
        on:pointercancel={pointerCancel}
        on:contextmenu|preventDefault
      >
        {#if !t.br}
          <Tile kind={t.kind} red={t.red} size={handSize} clickable={tileEnabled(t.id)} selected={$queuedDiscard === t.id} />
        {/if}
      </div>
    {/each}
  </div>
</div>

<svelte:window on:pointerdown={outside} />

<style>
  /* the tray: everything under the mat. Every row in it has a fixed height, so
     the mat above never resizes as things come and go. */
  .handbar {
    position: relative;
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 6px 8px calc(8px + env(safe-area-inset-bottom));
  }
  .controls {
    display: flex;
    gap: 8px;
    flex-wrap: nowrap;
    align-items: center;
    justify-content: center;
    height: 46px;
    max-width: 100%;
  }
  /* the info strip: one line, fixed height; overflow scrolls sideways */
  .strip {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 6px;
    height: 42px;
    width: 100%;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
  }
  .strip::-webkit-scrollbar {
    display: none;
  }
  .strip > :first-child { margin-left: auto; }
  .strip > :last-child { margin-right: auto; }
  .strip > * { flex: none; }
  .idle {
    font-size: 11px;
    font-weight: 600;
    color: #ffffff45;
    letter-spacing: 0.2px;
  }
  /* hints float just above the tray, over the bottom of the mat */
  .toast {
    position: absolute;
    left: 50%;
    bottom: 100%;
    transform: translate(-50%, -6px);
    z-index: 40;
    pointer-events: none;
    white-space: nowrap;
    padding: 5px 12px;
    border-radius: 999px;
    background: #0b1512e6;
    border: 1px solid #ffffff1f;
    font-size: 11px;
    font-weight: 600;
    color: #ffffffb0;
    box-shadow: 0 6px 16px #0008;
    animation: toastin 0.18s ease both;
  }
  .toast.warn { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 45%, transparent); }
  .toast.premove { color: #4aa3df; }
  @keyframes toastin {
    from { opacity: 0; transform: translate(-50%, 2px); }
    to { opacity: 1; transform: translate(-50%, -6px); }
  }
  .fu {
    font-size: 10.5px;
    font-weight: 800;
    color: #e4ece8;
    background: #ffffff14;
    border-radius: 6px;
    padding: 3px 6px;
    white-space: nowrap;
  }
  .fu.yaku {
    color: #241a05;
    background: var(--gold);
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
    padding: 4px 12px 4px 8px;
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
    align-content: center;
    width: 100%;
    row-gap: 0; /* rows are split by explicit .br cells, which carry the spacing */
    padding-bottom: 5px;
  }
  /* an explicit row break (rows are packed in script so groups never straddle) */
  .br {
    flex-basis: 100%;
    height: 11px; /* room for the group brackets under the row above */
    pointer-events: none;
  }
  .slot {
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none; /* long-press is ours, not the OS menu's */
  }
  /* long-press in progress: the tile sinks in, then the group lifts out */
  .slot.holding {
    animation: hold 0.38s ease-in forwards;
  }
  @keyframes hold {
    to { translate: 0 2px; scale: 0.92; }
  }
  /* the tapped tile itself: a small marker over it (its copies glow on the mat) */
  .slot.spotted::before {
    content: '';
    position: absolute;
    left: 50%;
    top: -7px;
    width: 6px;
    height: 6px;
    margin-left: -3px;
    border-radius: 50%;
    background: #ffe066;
    box-shadow: 0 0 6px #ffe066;
    pointer-events: none;
  }
  .slot.drawn.spotted::before {
    left: 50%;
    top: -7px;
    bottom: auto;
    width: 6px;
  }

  /* ---- groups ---- */
  /* a colored bracket under the group's tiles, bridging the gaps between them */
  .slot.g::after {
    content: '';
    position: absolute;
    left: -2px;
    right: -2px;
    bottom: -7px;
    height: 3px;
    background: var(--gc);
    box-shadow: 0 0 8px color-mix(in srgb, var(--gc) 55%, transparent);
    pointer-events: none;
    transition: height 0.15s ease, bottom 0.15s ease;
  }
  .slot.g.gs::after {
    left: 3px;
    border-top-left-radius: 3px;
    border-bottom-left-radius: 3px;
  }
  .slot.g.ge::after {
    right: 3px;
    border-top-right-radius: 3px;
    border-bottom-right-radius: 3px;
  }
  /* the group being edited lifts out of the hand; the others step back */
  .slot {
    translate: 0 0;
    transition: transform 0.08s ease, translate 0.18s cubic-bezier(0.2, 1.4, 0.4, 1), filter 0.15s ease;
  }
  .hand.editing .slot:not(.gact) {
    filter: brightness(0.82) saturate(0.85);
  }
  .slot.gact {
    translate: 0 -7px;
  }
  .slot.gact::after {
    height: 4px;
    bottom: -8px;
  }
  .slot.gact :global(.tile img) {
    filter: drop-shadow(0 0 0.5px var(--gc)) drop-shadow(0 6px 9px rgba(0, 0, 0, 0.45));
  }
  /* a drawn tile that just slid home into its group */
  .slot.joined :global(.tile img) {
    animation: joinglow 0.9s ease-out;
  }
  @keyframes joinglow {
    0% { filter: drop-shadow(0 0 0 var(--gc)); }
    30% { filter: drop-shadow(0 0 7px var(--gc)) drop-shadow(0 0 3px var(--gc)); }
    100% { filter: drop-shadow(0 0 0 transparent); }
  }
  /* refused discard: a little "no" shake */
  .slot.shake {
    animation: nope 0.36s ease;
  }
  @keyframes nope {
    0%, 100% { translate: 0 0; }
    20% { translate: -5px 0; }
    40% { translate: 5px 0; }
    60% { translate: -3px 0; }
    80% { translate: 3px 0; }
  }

  .gchip {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 4px 6px 4px 9px;
    border-radius: 11px;
    background: #0c1a16cc;
    border: 1px solid color-mix(in srgb, var(--gc) 45%, transparent);
    box-shadow: inset 3px 0 0 var(--gc);
    animation: chipin 0.22s cubic-bezier(0.2, 1.3, 0.4, 1) both;
  }
  .gchip.active {
    border-color: var(--gc);
    box-shadow: inset 3px 0 0 var(--gc), 0 0 0 1px var(--gc), 0 4px 14px color-mix(in srgb, var(--gc) 30%, transparent);
  }
  @keyframes chipin {
    from { transform: scale(0.85); opacity: 0; }
    to { transform: scale(1); opacity: 1; }
  }
  .gchip :global(.tile) {
    pointer-events: none;
  }
  .want {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .want.dead {
    opacity: 0.55;
  }
  .want.dead b {
    color: #ff8a8c;
  }
  .wtxt {
    display: flex;
    flex-direction: column;
    gap: 2px;
    line-height: 1;
  }
  .wtxt b {
    font-size: 10.5px;
    font-weight: 700;
    color: #e4ece8;
    white-space: nowrap;
  }
  .pips {
    display: flex;
    gap: 2px;
  }
  .pips i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    box-sizing: border-box;
  }
  .pips i.live { background: #f2f6f4; }
  .pips i.mine { background: var(--gc); }
  .pips i.other { border: 1.5px solid #ffffff55; }
  .pips i.gone { background: #e5484d; }
  .done,
  .noread {
    font-size: 11px;
    font-weight: 700;
    color: color-mix(in srgb, var(--gc) 80%, #fff);
    padding: 3px 2px;
  }
  .noread {
    color: #ffffff80;
    font-weight: 600;
  }
  .arm {
    border: 1px solid var(--gc);
    background: transparent;
    color: color-mix(in srgb, var(--gc) 75%, #fff);
    border-radius: 999px;
    padding: 4px 10px;
    font-size: 11px;
    font-weight: 800;
    text-transform: capitalize;
    cursor: pointer;
  }
  .arm.on {
    background: var(--gc);
    color: #06140f;
    box-shadow: 0 0 10px color-mix(in srgb, var(--gc) 55%, transparent);
  }
  .ungroup {
    border: none;
    background: #ffffff14;
    color: #ffffffaa;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    font-size: 11px;
    cursor: pointer;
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
