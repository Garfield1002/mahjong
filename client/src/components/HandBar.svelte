<script lang="ts">
  import { uiScale, toggleLabels, keyHelp } from '../lib/ui';
  import { flip } from 'svelte/animate';
  import Tile from './Tile.svelte';
  import { haptic } from '../lib/fx';
  import { clocks, away, sendBack } from '../lib/net';
  import { waitsOf } from '../lib/waits';
  import { soundOn, toggleSound, play } from '../lib/sound';
  import { onDestroy } from 'svelte';
  import { auto, queuedDiscard, premoveCanceled, togglePremove } from '../lib/auto';
  import { handOrder, orderConcealed, resetOrder, discardArmed } from '../lib/hand';
  import {
    groups, activeGroup, blockedDiscard, justJoined, arrange, intentOf, liveAny, worthOf, packRows,
    tapTile, holdTile, closeGroup, toggleArmed, dissolve, syncGroups, spotKind, type Group,
  } from '../lib/groups';
  import type { PlayerView, Action } from '@mahjong/shared';
  import type { TileView } from '@mahjong/engine';

  export let view: PlayerView;
  export let onAct: (a: Action) => void;
  /** reviewing a finished game: the replay controls take the live controls' place */
  export let review = false;
  /** the course: no auto-play chips or premoves (they work only online) */
  export let coach = false;
  /** the course's mahjong lessons: no premoves, no auto chips (a lesson's moves are its own) */
  export let simple = false;
  /** show furiten (the course hides it until its lesson) */
  export let furitenMark = true;
  /** the course refused a move: bumped so a call you pressed comes back */
  export let refusals = 0;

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
  /** tiles in a group of yours: kept (the coach's groups are only a reading) */
  $: kept = new Set($groups.flatMap((g) => (g.coach ? [] : g.tiles)));
  // the trash group: the premove queue, gathered at the end of the hand in play
  // order (leftmost goes first). Display only — unlike real groups it isn't
  // protected; these tiles are on their way out.
  $: queued = $queuedDiscard.filter((id) => hand.some((t) => t.id === id) && id !== drawnId);
  $: trash = queued.length ? ({ id: TRASH, color: TRASH_COLOR, tiles: queued, armed: false } as Group) : undefined;
  $: shownGroups = trash ? [...$groups, trash] : $groups;
  $: showOf = new Map<number, Group>(shownGroups.flatMap((g) => g.tiles.map((id) => [id, g] as [number, Group])));
  $: ordered = [
    ...arrange(
      orderConcealed(hand.filter((t) => (t.id !== drawnId || !drawnLoose) && !queued.includes(t.id)), $handOrder),
      $groups,
    ),
    ...queued.map((id) => hand.find((t) => t.id === id)!),
  ];
  // rows of 7 that never split a group; explicit row breaks so flex-wrap never decides
  $: rows = packRows(ordered, shownGroups, COLS, drawnLoose ? drawn : undefined);
  type Cell = (TileView & { br?: false; g?: Group; s?: boolean; e?: boolean }) | { br: true; id: string };
  $: cells = rows.flatMap((row, ri) => [
    ...(ri > 0 ? [{ br: true as const, id: `br${ri}` }] : []),
    ...row.map((t, i) => {
      const g = showOf.get(t.id);
      return { ...t, g, s: !!g && showOf.get(row[i - 1]?.id ?? -1) !== g, e: !!g && showOf.get(row[i + 1]?.id ?? -1) !== g };
    }),
  ]) as Cell[];
  const TRASH = -1;
  const TRASH_COLOR = '#8d9b96';
  // the hand always reserves two rows, so the tray never changes height
  $: tileH = Math.round(handSize * (4 / 3));
  // under each row: the group brackets, then the group pills
  const ROW_GAP = 34;
  $: handMinH = Math.max(rows.length, wide ? 1 : 2) * (tileH + ROW_GAP) - ROW_GAP + 30;

  // the chips list groups in the order they appear in the hand
  $: kindOf = new Map(hand.map((t) => [t.id, t.kind]));
  $: seatWind = 27 + ((view.you - view.dealer + 4) % 4);
  // one pill per group, hung under the group's tiles
  $: pills = new Map(
    $groups.map((g) => {
      const kinds = g.tiles.map((id) => kindOf.get(id)!).filter((k) => k !== undefined);
      const it = intentOf(kinds);
      const any = it.wants.length ? liveAny(view, it.wants) : { left: 0, odds: 0 };
      const worth = worthOf(kinds, seatWind, view.roundWind);
      // the pill is centred under the group: its width in tiles
      const w = g.tiles.length * handSize + (g.tiles.length - 1) * 4;
      return [g.id, { g, kinds, it, any, worth, w }] as const;
    }),
  );
  const pct = (x: number) => (x <= 0 ? '0%' : x < 0.01 ? '<1%' : `${Math.round(x * 100)}%`);

  // FLIP-slide tiles into their new slots, except the one under the finger
  function slide(node: Element, fromTo: { from: DOMRect; to: DOMRect }) {
    if (node.classList.contains('dragging')) return { duration: 0 };
    return flip(node, fromTo, { duration: 240 });
  }

  // tapping anywhere outside the hand / chips finishes editing and clears the spotlight
  function outside(e: PointerEvent) {
    kbMode = false;
    const el = e.target as HTMLElement;
    if (el.closest?.('.hand .slot') || el.closest?.('.strip')) return;
    // in the course the light is the coach's: a tap on Riichi mustn't put it out
    if (!coach) spotKind.set(null);
    if ($activeGroup != null) closeGroup();
  }
  $: if (view.phase !== 'playing' && $spotKind != null) spotKind.set(null);

  // a plain tap: light up every visible copy of this tile on the mat (tap again
  // to clear). While a group is open, the tap also toggles the tile in/out of it.
  // a second tap on the same tile, quickly: discard it (or queue it on others' turns)
  const DOUBLE_TAP_MS = 330;
  let lastTap = { id: -1, t: 0 };
  function tap(id: number) {
    const now = performance.now();
    if ($activeGroup == null && lastTap.id === id && now - lastTap.t < DOUBLE_TAP_MS) {
      lastTap = { id: -1, t: 0 };
      spotKind.set(null);
      quickDiscard(id);
      return;
    }
    lastTap = { id, t: now };
    const kind = kindOf.get(id);
    if ($activeGroup != null) {
      tapTile(id);
      spotKind.set(kind ?? null);
    } else {
      spotKind.update((k) => (k === kind ? null : kind ?? null));
    }
  }

  /** discard without dragging (double-tap, keyboard); premove on others' turns */
  function quickDiscard(id: number) {
    if (!playing) return;
    if (kept.has(id)) {
      refuse(id); // grouped tiles are kept
      return;
    }
    if (isMyTurn) {
      if (tileEnabled(id) && !undiscardable.has(id)) discardTile(id);
    } else if (!simple) togglePremove(id);
  }

  // keyboard (the full list: KeyHelp.svelte, opened with ?):
  //  ←/→ pick a tile (Home/End: first/last), ↑ / Enter / Space throw it, D throws
  //  the drawn tile; T tsumo, R riichi; K kan. On a call: 1–9 the options in
  //  order, P pon, C chi, K kan, R ron, Esc / X pass. W / A the win and auto
  //  chips, S sort, M sound, L tile labels. (Shift+arrows react: Table.)
  let kbSel: number | null = null;
  // every tile has a key: the number row, by position (e.code, so any layout),
  // left to right as the hand reads — ` 1 2 … 0 - = and Backspace for the 14th
  const ROW = ['Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal', 'Backspace'];
  const US = ['`', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '=', '⌫'];
  /** what each key prints on this keyboard (AZERTY: ² & é …), where the browser says */
  let capOf: string[] = US;
  (navigator as any).keyboard?.getLayoutMap?.().then((m: Map<string, string>) => {
    capOf = ROW.map((c, i) => (c === 'Backspace' ? '⌫' : (m.get(c) ?? US[i]!).toUpperCase()));
  }).catch(() => {});
  /** the player is using the keyboard: show each tile's key under it (a tap hides them) */
  let kbMode = false;
  $: handIds = rows.flat().map((t) => t.id);
  function onKey(e: KeyboardEvent) {
    if (!playing || (e.target as HTMLElement)?.closest?.('input, textarea')) return;
    if (e.ctrlKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    const done = () => e.preventDefault();
    // a tile's key (a digit on a call picks the option instead, below)
    const at = ROW.indexOf(e.code);
    if (at >= 0 && !(showCalls && !e.altKey && !e.shiftKey && /^Digit[1-9]$/.test(e.code))) {
      const id = handIds[at];
      if (id == null) return;
      kbMode = true;
      done();
      if (e.altKey) {
        // Alt: start a group with it (or, with one open, put it in / take it out)
        if ($activeGroup != null) tapTile(id);
        else {
          holdTile(id);
          if ($queuedDiscard.includes(id)) togglePremove(id);
        }
        spotKind.set(kindOf.get(id) ?? null);
      } else if (e.shiftKey) {
        // Shift: throw it (on others' turns: queue it)
        quickDiscard(id);
        kbSel = null;
        spotKind.set(null);
      } else if ($activeGroup != null) {
        tapTile(id);
        spotKind.set(kindOf.get(id) ?? null);
      } else {
        kbSel = id;
        spotKind.set(kindOf.get(id) ?? null);
      }
      return;
    }
    if (e.altKey || e.shiftKey) return;
    // an open group: Enter or Esc closes it
    if ($activeGroup != null && (e.key === 'Enter' || e.key === 'Escape')) return closeGroup(), done();
    // G: a group around the picked tile (Alt+tile, where the browser keeps Alt)
    if (k === 'g' && kbSel != null) return holdTile(kbSel), done();
    // anytime
    if (k === 'l') return toggleLabels(), done();
    if (k === 'm') return toggleSound(), done();
    if (k === 's' && $handOrder) return resetOrder(), done();
    if (k === 'w' && !simple) return auto.update((a) => ({ ...a, win: !a.win })), done();
    if (k === 'a' && !simple) return auto.update((a) => ({ ...a, tsumogiri: !a.tsumogiri })), done();
    // a call on offer
    if (showCalls) {
      const n = Number(e.key);
      const byKey: Record<string, Action['type'][]> = { r: ['ron'], p: ['pon'], c: ['chi'], k: ['daiminkan'] };
      const pick =
        n >= 1 && n <= claimActions.length ? claimActions[n - 1] : byKey[k] ? claimActions.find((a) => byKey[k]!.includes(a.type)) : undefined;
      if (pick) return doClaim(pick), done();
      if ((e.key === 'Escape' || k === 'x') && canPass) return doClaim({ type: 'pass', seat: view.you }), done();
    }
    // your turn
    if (isMyTurn && k === 't' && canTsumo) return onAct({ type: 'tsumo', seat: view.you }), done();
    if (isMyTurn && k === 'r' && canRiichi && !inRiichi) return (riichiArmed = !riichiArmed), done();
    if (isMyTurn && k === 'k' && (ankanKinds.length || kakanKinds.length)) {
      const ak = ankanKinds[0];
      return onAct(ak != null ? { type: 'ankan', seat: view.you, kind: ak } : { type: 'kakan', seat: view.you, kind: kakanKinds[0]! }), done();
    }
    if (isMyTurn && k === 'd' && drawnId != null) return quickDiscard(drawnId), (kbSel = null), spotKind.set(null), done();
    const ids = rows.flat().map((t) => t.id);
    if (!ids.length) return;
    const pickTile = (id: number) => {
      kbMode = true;
      kbSel = id;
      spotKind.set(kindOf.get(id) ?? null);
      done();
    };
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const i = kbSel == null ? -1 : ids.indexOf(kbSel);
      const next = e.key === 'ArrowRight' ? (i + 1) % ids.length : (i - 1 + ids.length) % ids.length;
      pickTile(ids[i < 0 ? (e.key === 'ArrowRight' ? 0 : ids.length - 1) : next]!);
    } else if (e.key === 'Home') pickTile(ids[0]!);
    else if (e.key === 'End') pickTile(ids[ids.length - 1]!);
    else if ((e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowUp') && kbSel != null && ids.includes(kbSel)) {
      quickDiscard(kbSel);
      kbSel = null;
      spotKind.set(null);
      done();
    } else if (e.key === 'Escape') {
      kbSel = null;
      spotKind.set(null);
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
      // grouping a tile means keeping it: it leaves the trash
      if ($queuedDiscard.includes(id)) togglePremove(id);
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
  let cancelTimer: ReturnType<typeof setTimeout> | undefined;
  $: if ($premoveCanceled) {
    clearTimeout(cancelTimer);
    cancelTimer = setTimeout(() => premoveCanceled.set(null), 2800);
  }
  let joinTimer: ReturnType<typeof setTimeout> | undefined;
  $: if ($justJoined != null) {
    clearTimeout(joinTimer);
    joinTimer = setTimeout(() => justJoined.set(null), 900);
  }

  // fixed tile size: scale to a constant 7-per-row grid so tiles never resize
  // as the hand count changes
  // a wide landscape screen (desktop, tablet) has room for the hand in one row
  let viewW = 390;
  $: wide = viewW >= 900 && viewW >= viewH * 1.2; // same test as the CSS (min-aspect-ratio: 6/5)
  $: COLS = wide ? 14 : 7;
  let handW = 0;
  let viewH = 844;
  // seven per row must always fit the width (else the browser wraps a row:
  // a 3rd row grows the tray), and on short phones the two rows stay small
  // enough to leave the mat room: tiles take at most ~36% of the height
  $: byHeight = Math.floor((viewH * 0.36 - 46 - 34 - 40) / (2 * (4 / 3)));
  $: handSize = handW
    ? wide
      ? Math.max(28, Math.min(Math.round(44 * $uiScale), Math.floor((viewH * 0.13) / (4 / 3)), Math.floor((handW - (COLS - 1) * 4 - 40) / (COLS + 0.5))))
      : Math.max(28, Math.min(56, byHeight, Math.floor((handW - (COLS - 1) * 4 - 30) / COLS)))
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
    // Once the tile is clearly above the hand it's on its way to the mat whatever
    // the angle (a wide desktop hand makes edge tiles travel mostly sideways).
    const pulling = (dy < 0 && Math.abs(dy) >= Math.abs(dx)) || e.clientY < handTop - 8;
    if (pulling && kept.has(dragId)) {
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
      else if (kept.has(id) && dy < -6) refuse(id);
      else if (overMat && isMyTurn) discardTile(id);
      else if (overMat && !simple) togglePremove(id);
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
  // right after a call some tiles can't be discarded (kuikae): grey them out
  $: undiscardable = new Set(
    isMyTurn && !view.seats[view.you]?.riichi
      ? (view.seats[view.you]?.hand ?? [])
          .map((t) => t.id)
          .filter((id) => !view.legal.some((a) => a.type === 'discard' && (a as any).tileId === id))
      : [],
  );
  $: canTsumo = view.legal.some((a) => a.type === 'tsumo');
  $: riichiTiles = new Set(
    view.legal.filter((a) => a.type === 'discard' && a.riichi).map((a: any) => a.tileId),
  );
  $: canRiichi = riichiTiles.size > 0;
  $: kyuushu = isMyTurn ? view.legal.find((a) => a.type === 'kyuushu') : undefined;
  $: ankanKinds = view.legal.filter((a) => a.type === 'ankan').map((a: any) => a.kind);
  $: kakanKinds = view.legal.filter((a) => a.type === 'kakan').map((a: any) => a.kind);

  $: playing = view.phase === 'playing';
  $: inRiichi = self?.riichi ?? false;

  // the engine tells us when the hand is shape-complete on an available tile but
  // the win is illegal, so we can say WHY there's no Ron/Tsumo button
  $: blocked = playing ? view.blockedWin : undefined;
  // while tenpai: what I'm waiting on, how many are left, and whether I'm furiten
  $: waits = playing ? waitsOf(view) : null;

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
    ronGuard = null;
  }
  // only when the count really changes (a refused call comes back)
  let refusalsSeen = 0;
  $: if (refusals !== refusalsSeen) {
    refusalsSeen = refusals;
    claimActed = false;
  }
  $: showCalls = claimActions.length > 0 && !claimActed;
  // a call offer is a moment: buzz once when it opens
  let callsWere = false;
  $: if (showCalls !== callsWere) {
    callsWere = showCalls;
    if (showCalls) {
      haptic(claimActions.some((a) => a.type === 'ron') ? [40, 50, 40] : 25);
      play('offer');
    }
  }
  // the claim window closes when MY clock runs out: time the Pass bar to it
  $: myClock = $clocks[view.you];
  // the Pass bar runs through my free time and bank, drawn to scale
  function passBar(c: typeof myClock) {
    if (!c) return { ms: 8000, start: 1 };
    const ms = Math.max(0, c.bankEnd - Date.now());
    return { ms, start: Math.min(1, ms / Math.max(1, c.full + c.total)) };
  }
  // the last 3 seconds of my clock tick (once per second), so time running out
  // is heard, not just seen
  let hurryTimers: ReturnType<typeof setTimeout>[] = [];
  let hurryId: number | undefined;
  $: if (myClock?.id !== hurryId) {
    hurryId = myClock?.id;
    hurryTimers.forEach(clearTimeout);
    hurryTimers = [];
    if (myClock) {
      const left = myClock.bankEnd - Date.now();
      for (const at of [3000, 2000, 1000]) if (left > at) hurryTimers.push(setTimeout(() => play('hurry'), left - at));
    }
  }
  onDestroy(() => hurryTimers.forEach(clearTimeout));
  // fixed per decision, like the seat bars
  let pass = passBar(undefined);
  let passId: number | null | undefined;
  $: if (myClock?.id !== passId) {
    passId = myClock?.id;
    pass = passBar(myClock);
  }
  $: passMs = pass.ms;
  $: amAway = $away.includes(view.you);
  // the tray's height, for things that must float just above it (own call banner)
  let trayH = 0;
  $: if (typeof document !== 'undefined' && trayH) document.documentElement.style.setProperty('--tray-h', `${trayH}px`);
  const KANJI: Record<string, string> = { pon: '碰', chi: '吃', daiminkan: '槓', ron: '栄和' };
  /** a call tapped while a Ron is on offer: held once, so a win isn't thrown away by a slip */
  let ronGuard: Action['type'] | null = null;
  function doClaim(a: Action) {
    const ronOpen = claimActions.some((x) => x.type === 'ron');
    if (ronOpen && a.type !== 'ron' && a.type !== 'pass' && ronGuard !== a.type) {
      ronGuard = a.type;
      haptic([20, 40, 20]);
      return;
    }
    ronGuard = null;
    claimActed = true;
    onAct(a);
  }

  interface PTile { kind: number; red: boolean; taken: boolean; color?: string }
  // hand tiles of a kind, grouped ones first (a call that uses a grouped tile shows
  // that tile with its group's underline)
  // (the red five only when the call chose it: the engine keeps it in hand otherwise)
  function fromHand(kind: number, n: number, red = false): PTile[] {
    return hand
      .filter((t) => t.kind === kind)
      .sort((x, y) => (red ? Number(!!y.red) - Number(!!x.red) : Number(!!x.red) - Number(!!y.red)) || Number(groupOf.has(y.id)) - Number(groupOf.has(x.id)))
      .slice(0, n)
      .map((t) => ({ kind: t.kind, red: !!t.red, taken: false, color: groupOf.get(t.id)?.color }));
  }
  // `_groups` is passed only so the template re-renders previews when groups change
  function preview(a: Action, _groups: Map<number, Group>): PTile[] {
    const ct = claimTile;
    if (!ct) return [];
    const taken = { kind: ct.kind, red: !!ct.red, taken: true };
    if (a.type === 'chi') {
      // a.tiles are tile KINDS (from the engine's chiOptions), not ids
      const mine = (a.tiles as number[]).flatMap((k) => fromHand(k, 1, !!a.red));
      return [...mine, taken].sort((x, y) => x.kind - y.kind);
    }
    if (a.type === 'pon') return [...fromHand(ct.kind, 2, !!a.red), taken];
    if (a.type === 'daiminkan') return [...fromHand(ct.kind, 3), taken];
    if (a.type === 'ron') return [taken];
    return [];
  }
  const callLabel = (t: string) => (t === 'daiminkan' ? 'Kan' : t === 'ron' ? 'Ron' : t === 'pon' ? 'Pon' : 'Chi');

  function tileEnabled(id: number): boolean {
    if (!playing) return false;
    if (isMyTurn && riichiArmed) return riichiTiles.has(id);
    return true; // tappable to discard (your turn) or to queue (others' turn)
  }
</script>

<div class="handbar" class:myturn={isMyTurn && playing} class:coach bind:clientHeight={trayH}>
  {#if showCalls}
    <!-- pick the exact meld to call -->
    <div class="calls" class:many={claimActions.length + (canPass ? 1 : 0) >= 4}>
      {#each claimActions as a, i}
        <button class="call {a.type === 'ron' ? 'ron' : ''}" style="animation-delay:{60 + i * 60}ms" aria-label={callLabel(a.type) + ('red' in a && a.red ? ' with the red five' : '')} on:click={() => doClaim(a)}>
          <span class="kanji">{KANJI[a.type] ?? ''}<small class="cw">{callLabel(a.type)}</small></span>
          <span class="ctiles">
            {#each preview(a, groupOf) as p}
              <span class="ct" class:taken={p.taken} class:grouped={!!p.color} style={p.color ? `--gc:${p.color}` : ''}><Tile kind={p.kind} red={p.red} size={claimActions.length >= 3 ? 17 : 22} /></span>
            {/each}
          </span>
        </button>
      {/each}
      {#if ronGuard}
        <!-- you tapped a call, but this tile wins your hand: one more tap calls anyway -->
        <p class="ronguard" role="alert"><b>You can Ron!</b> This tile wins your hand. Tap {callLabel(ronGuard)} again to call it anyway.</p>
      {/if}
      {#if canPass}
        <button class="call pass" style="animation-delay:{60 + claimActions.length * 60}ms" on:click={() => doClaim({ type: 'pass', seat: view.you })}>
          <span class="plabel">Pass</span>
          {#if myClock}{#key myClock.id}<span class="ptimer" style="--dur:{passMs}ms;--hurry:{Math.max(0, passMs - 2000)}ms;--start:{pass.start}"></span>{/key}{/if}
        </button>
      {/if}
    </div>
  {/if}

  <!-- my waits (tenpai): a small ivory slip on the mat's bottom-left edge; the
       "can't win" explainer below says it better when that's showing -->
  {#if waits && !blocked}
    <div class="waits" class:furi={waits.furiten} aria-label="waits">
      <span class="wk">待</span>
      {#each waits.waits as w}
        <span class="wt" class:dead={w.left === 0}><Tile kind={w.kind} size={18} /><b>{w.left}</b></span>
      {/each}
      {#if waits.furiten && furitenMark}<span class="furiseal" title="furiten">振</span>{/if}
    </div>
  {/if}

  <!-- things that come and go float over the bottom of the mat, never taking tray space -->
  <div class="floaters">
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
    {#if $premoveCanceled}
      {@const pc = $premoveCanceled}
      <div class="toast cancel">
        {#each pc.items as it}
          <span class="tt"><Tile kind={it.premove} size={14} /><i>+</i><Tile kind={pc.drawn} size={14} /><em>{it.impact}</em></span>
        {/each}
        premove{pc.items.length > 1 ? 's' : ''} canceled
      </div>
    {/if}
  </div>

  <!-- a big screen: the buttons and chips a size up with the tiles -->
  <div class="controls" style={wide && $uiScale > 1 ? `zoom:${$uiScale}` : undefined}>
    {#if canTsumo}
      <button class="btn win" on:click={() => onAct({ type: 'tsumo', seat: view.you })}>Tsumo</button>
    {/if}
    {#if kyuushu}
      <!-- nine different terminals/honors on the first draw: the hand may be abandoned -->
      <button class="btn call kyu" on:click={() => kyuushu && onAct(kyuushu)}>Abort <small>九種九牌</small></button>
    {/if}
    {#if isMyTurn && canRiichi && !inRiichi}
      <button class="btn rii" class:armed={riichiArmed} on:click={() => (riichiArmed = !riichiArmed)}>
        Riichi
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

    {#if amAway}
      <!-- a bot is playing for me: one tap takes the seat back -->
      <button class="btn back" on:click={sendBack}>I'm back</button>
    {/if}
    {#if review}
      <slot name="controls" />
    {:else}
    <div class="autos">
      {#if !simple}
      <button class="achip" class:on={$auto.win} on:click={() => auto.update((a) => ({ ...a, win: !a.win }))}>win</button>
      <button class="achip" class:on={$auto.passCalls} on:click={() => auto.update((a) => ({ ...a, passCalls: !a.passCalls }))}>pass</button>
      <button class="achip" class:on={$auto.tsumogiri} on:click={() => auto.update((a) => ({ ...a, tsumogiri: !a.tsumogiri }))}>auto</button>
      {/if}
      {#if $handOrder}<button class="achip act" on:click={resetOrder}>↕ sort</button>{/if}
      {#if wide}<button class="achip act" on:click={() => keyHelp.update((v) => !v)} aria-label="keyboard">⌨ keys</button>{/if}
      <button class="achip snd" class:on={$soundOn} on:click={toggleSound} aria-label={$soundOn ? 'sound on' : 'sound off'} aria-pressed={$soundOn}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M2 6h3l4-3v10l-4-3H2z" />{#if $soundOn}<path d="M11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.6a6 6 0 0 1 0 8.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />{:else}<path d="M11.5 6l3 4m0-4l-3 4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />{/if}</svg>
      </button>
    </div>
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
        class:joined={$justJoined === t.id}
        class:shake={$blockedDiscard === t.id}
        class:trash={!t.br && t.g?.id === TRASH}
        class:dragging={dragId === t.id}
        class:armed={dragId === t.id && overMat && isMyTurn}
        class:kbsel={!t.br && kbSel === t.id}
        class:nodisc={!t.br && (undiscardable.has(t.id) || (riichiArmed && isMyTurn && !riichiTiles.has(t.id)))}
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
          <Tile kind={t.kind} red={t.red} size={handSize} clickable={tileEnabled(t.id)} />
          {#if kbMode && handIds.indexOf(t.id) >= 0}<span class="kcap" aria-hidden="true">{capOf[handIds.indexOf(t.id)]}</span>{/if}
          {#if t.s && t.g?.id === TRASH}
            <!-- the trash group's pill: these go out first-to-last, left to right -->
            <div class="gpill tpill" style="--gw:{queued.length * handSize + (queued.length - 1) * 4}px;--gc:{TRASH_COLOR}" on:pointerdown|stopPropagation>
              <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M6 1h4l.5 1H14v1.6H2V2h3.5L6 1Zm-3 3.6h10l-.8 10a1 1 0 0 1-1 .9H4.8a1 1 0 0 1-1-.9L3 4.6Zm3 1.6v7.6h1.3V6.2H6Zm2.7 0v7.6H10V6.2H8.7Z"/></svg>
              <b>{queued.length}</b>
            </div>
          {/if}
          {#if t.s && t.g && pills.get(t.g.id)}
            {@const c = pills.get(t.g.id)}
            {#if c && (c.it.complete || c.it.wants.length || $activeGroup === c.g.id)}
              <!-- the group's pill, hung under its tiles -->
              <div class="gpill" class:active={$activeGroup === c.g.id} style="--gw:{c.w}px;--gc:{c.g.color}" on:pointerdown|stopPropagation>
                {#if c.it.complete}
                  <span class="done">✓{#if c.worth && c.worth.fu} {c.worth.fu} fu{/if}</span>
                  {#if c.worth?.yakuhai}<span class="yk" title="yakuhai">役</span>{/if}
                {:else if c.it.wants.length}
                  <span class="wants">{#each c.it.wants as k}<Tile kind={k} size={13} />{/each}</span>
                  <b class:dead={c.any.left === 0}>{c.any.left === 0 ? 'dead' : `${c.any.left} · ${pct(c.any.odds)}`}</b>
                  {#if c.worth}<span class="vfu">+{c.worth.fu}</span>{/if}
                  {#if c.it.call && c.any.left > 0 && !inRiichi}
                    <!-- 碰 pon / 吃 chi: outlined = suggestion, filled = will auto-call -->
                    <button class="arm" class:on={c.g.armed} on:click={() => toggleArmed(c.g.id)}
                      aria-label="{c.g.armed ? 'disarm' : 'arm'} auto-{c.it.call}" aria-pressed={c.g.armed}>
                      {c.it.call === 'pon' ? '碰' : '吃'}
                    </button>
                  {/if}
                {/if}
                {#if $activeGroup === c.g.id}
                  <button class="ungroup" aria-label="ungroup" on:click={() => dissolve(c.g.id)}>✕</button>
                {/if}
              </div>
            {/if}
          {/if}
        {/if}
      </div>
    {/each}
  </div>
</div>

<svelte:window on:pointerdown={outside} on:keydown={onKey} bind:innerHeight={viewH} bind:innerWidth={viewW} />

<style>
  /* the tray: everything under the mat. Every row in it has a fixed height, so
     the mat above never resizes as things come and go. */
  .handbar {
    /* dragging tiles must never select page text */
    user-select: none;
    -webkit-user-select: none;
    position: relative;
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 6px 8px calc(8px + env(safe-area-inset-bottom));
    /* a quiet sheet of washi under the hand, ruled off from the mat */
    background: var(--bg);
    box-shadow: inset 0 1px 0 color-mix(in srgb, var(--text) 12%, transparent), 0 -8px 20px #00000040;
  }
  .handbar::after {
    content: '';
    position: absolute;
    inset: 0;
    z-index: -1;
    pointer-events: none;
    background-image: var(--grain);
    opacity: 0.05;
  }
  @media (prefers-color-scheme: light) {
    .handbar {
      box-shadow: inset 0 1px 0 #8a6a3f33, 0 -8px 20px #3b2a1414;
    }
    .handbar::after {
      filter: invert(1);
      mix-blend-mode: multiply;
      opacity: 0.14;
    }
  }
  /* paper grain and the your-turn glow sit behind the tiles */
  .handbar {
    isolation: isolate;
    /* the isolated tray must stack above the mat: its call buttons and hints
       float up over the board and have to stay tappable */
    z-index: 5;
  }
  .handbar::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: -1;
    pointer-events: none;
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


  /* hints float just above the tray, over the bottom of the mat */
  /* banner + hints float just above the tray, over the bottom of the mat */
  .waits {
    /* placed by the table (--waits-*): above your pond when the plate leaves room, else bottom-right */
    position: fixed;
    left: calc(var(--board-left, 0px) + var(--waits-x, 8px));
    top: calc(var(--board-top, 0px) + var(--waits-y, 0px));
    transform: translate(var(--waits-shift, 0px), -100%);
    z-index: 39;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 9px 4px 7px;
    border-radius: 5px;
    background: #f2e8d4;
    color: #17130f;
    border-left: 4px solid var(--shu);
    box-shadow: 0 6px 16px #0008;
    pointer-events: none;
    max-width: calc(100vw - 16px);
    animation: waitsin 0.3s cubic-bezier(0.25, 1.4, 0.45, 1) both;
  }
  @keyframes waitsin {
    from { transform: translateY(4px) scale(0.92); opacity: 0; }
  }
  .waits .wk {
    font-family: var(--brush);
    font-size: 18px;
    line-height: 1;
  }
  .waits .wt {
    display: inline-flex;
    align-items: flex-end;
    gap: 2px;
    line-height: 0;
  }
  .waits .wt b {
    font-family: var(--serif);
    font-size: 12px;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .waits .wt.dead {
    opacity: 0.45;
  }
  /* furiten: you can't ron on these — a small vermilion seal says so */
  .furiseal {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 3px;
    background: var(--shu);
    color: #fff3e4;
    font-family: var(--brush);
    font-size: 15px;
    line-height: 1;
    transform: rotate(-6deg);
  }
  .floaters {
    position: absolute;
    left: 50%;
    bottom: 100%;
    transform: translate(-50%, -6px);
    z-index: 40;
    display: flex;
    flex-direction: column-reverse;
    align-items: center;
    gap: 6px;
    pointer-events: none;
    width: max-content;
    max-width: calc(100vw - 16px);
  }
  .toast {
    white-space: normal;
    text-align: center;
    max-width: calc(100vw - 24px);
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
  .toast.cancel {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    color: #4aa3df;
    border-color: #4aa3df66;
  }
  .toast .tt {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }
  .toast .tt i {
    font-style: normal;
    opacity: 0.6;
  }
  .toast .tt em {
    font-style: normal;
    margin-left: 3px;
    opacity: 0.8;
  }

  @keyframes toastin {
    from { opacity: 0; transform: translateY(6px); }
  }


  /* call prompt — a compact strip docked on the tray's top edge, so it covers
     only the bottom of your own pond, never the other ponds or the plate */
  .calls {
    position: fixed;
    left: 50%;
    bottom: calc(var(--tray-h, 230px) + 4px);
    transform: translateX(-50%);
    z-index: 46;
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    justify-content: center;
    align-items: stretch;
    width: max-content;
    max-width: calc(100vw - 16px);
    padding: 7px 8px;
    /* the same washi slip as the call banners: ivory, vermilion edge on the left */
    background: #f2e8d4;
    color: #17130f;
    border: 0;
    border-left: 6px solid var(--shu);
    border-radius: 6px;
    box-shadow: 0 14px 34px #000000a6;
    animation: callpop 0.36s cubic-bezier(0.25, 1.45, 0.45, 1) both;
  }
  /* four or five options on a narrow phone: one row, tighter */
  .calls.many {
    flex-wrap: nowrap;
    gap: 4px;
    padding: 6px 6px 6px 5px;
  }
  .calls.many .call {
    flex: 0 1 auto;
    min-width: 0;
    padding: 5px 6px 7px;
  }
  .calls.many .call.pass {
    min-width: 50px;
  }
  @keyframes callpop {
    0% { transform: translateX(-50%) translateY(40px) scale(0.85); opacity: 0; }
    100% { transform: translateX(-50%) translateY(0) scale(1); opacity: 1; }
  }
  /* the claim window closing: a vermilion bar burning down inside Pass,
     flickering in the last 2 seconds */
  .ptimer {
    position: absolute;
    left: 0;
    bottom: 0;
    height: 4px;
    width: 100%;
    background: var(--shu);
    transform-origin: left center;
    animation: deplete var(--dur, 8s) linear forwards, hurry 0.5s var(--hurry, 6s) steps(2, jump-none) infinite;
  }
  @keyframes hurry {
    50% { background: #ffd2c4; }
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
    gap: 3px;
    min-width: 62px;
    min-height: 60px;
    padding: 5px 9px 7px;
    animation: btnin 0.32s cubic-bezier(0.25, 1.5, 0.45, 1) both;
    border: none;
    border-radius: 12px;
    color: #1d1914;
    background: #fbf6ec;
    box-shadow: inset 0 0 0 1px #17130f1f, 0 2px 0 #17130f14;
    cursor: pointer;
    transition: transform 0.05s ease, filter 0.1s ease;
  }
  @keyframes btnin {
    from { transform: translateY(16px) scale(0.9); opacity: 0; }
  }
  .call:active {
    transform: translateY(2px) scale(0.97);
    filter: brightness(0.95);
  }
  .call .kanji {
    white-space: nowrap;
    font-family: var(--brush);
    font-size: 23px;
    line-height: 1;
    letter-spacing: -1px;
    color: #17130f;
  }
  /* the call's name beside its kanji, for those still learning them */
  .cw {
    margin-left: 5px;
    font-family: var(--sans, system-ui);
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 1px;
    text-transform: uppercase;
    vertical-align: middle;
    opacity: 0.75;
  }
  /* a slip of its own, just above the calls: the buttons keep their size */
  /* many calls on a narrow screen: the name goes under the kanji */
  .calls.many .cw {
    display: block;
    margin: 2px 0 0;
    font-size: 9.5px;
    text-align: center;
  }
  .calls.many .kanji {
    text-align: center;
  }
  .ronguard {
    position: absolute;
    left: 0;
    right: 0;
    bottom: calc(100% + 4px);
    margin: 0;
    padding: 6px 10px;
    border-radius: 8px;
    background: #fbf6ec;
    box-shadow: 0 4px 14px #0006;
    font-size: 12.5px;
    line-height: 1.3;
    text-align: center;
    color: #3d352a;
    animation: btnin 0.25s ease-out both;
  }
  .ronguard b {
    color: var(--shu);
  }
  .call.ron .kanji {
    color: var(--on-accent);
    font-size: 26px;
  }
  /* a ron on offer throbs: you don't want to miss it */
  .call.ron {
    animation: btnin 0.32s cubic-bezier(0.25, 1.5, 0.45, 1) both, ronpulse 0.9s 0.4s ease-in-out infinite;
  }
  @keyframes ronpulse {
    50% { box-shadow: 0 0 0 6px color-mix(in srgb, var(--shu) 35%, transparent), 0 4px 12px #0006; }
  }
  .call.ron {
    color: var(--on-accent);
    background: var(--shu);
    box-shadow: 0 2px 0 #00000026;
  }
  .call.pass {
    position: relative;
    overflow: hidden;
    min-width: 64px;
    color: #6b6151;
    background: transparent;
    box-shadow: inset 0 0 0 1px #17130f33;
  }
  .plabel {
    font-size: 13px;
    font-weight: 800;
    letter-spacing: 1px;
    text-transform: uppercase;
  }
  @keyframes deplete {
    from { transform: scaleX(var(--start, 1)); }
    to { transform: scaleX(0); }
  }
  .ctiles {
    display: flex;
    gap: 2px;
  }
  .ct.taken {
    outline: 2px solid var(--shu);
    outline-offset: 1px;
    border-radius: 5px;
  }
  .call.ron .ct.taken {
    outline-color: var(--on-accent);
  }
  .kan {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  /* riichi: a vermilion ink outline; it only fills once armed */
  .rii {
    background: transparent;
    border: 1px solid color-mix(in srgb, var(--accent) 70%, transparent);
    color: var(--accent);
    font-family: var(--serif);
    font-weight: 800;
    letter-spacing: 0.5px;
    box-shadow: none;
  }
  .rii.armed {
    background: var(--accent);
    border-color: transparent;
    color: var(--on-accent);
  }
  .btn.back {
    background: var(--accent);
    color: var(--on-accent);
    border-color: transparent;
    font-family: var(--serif);
    font-weight: 800;
    animation: backpulse 1.2s ease-in-out infinite;
  }
  @keyframes backpulse {
    50% { opacity: 0.75; }
  }
  .autos {
    display: inline-flex;
    gap: 6px;
  }
  .achip {
    position: relative;
    border: none;
    background: transparent;
    color: var(--muted);
    padding: 6px 10px 6px 18px;
    font-size: 12px;
    font-weight: 700;
    text-transform: lowercase;
  }
  /* a small ink dot: hollow when off, filled vermilion when on */
  .achip::before {
    content: '';
    position: absolute;
    left: 6px;
    top: 50%;
    width: 7px;
    height: 7px;
    margin-top: -3.5px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1.2px currentColor;
  }
  .achip.on {
    color: var(--accent);
  }
  /* a one-off action chip (sort): no toggle dot */
  .achip.act {
    padding-left: 8px;
  }
  .achip.act::before {
    display: none;
  }
  .kyu {
    font-family: var(--serif);
    font-weight: 800;
  }
  .kyu small {
    font-size: 0.7em;
    opacity: 0.75;
  }
  /* the sound toggle: an icon, no dot */
  .achip.snd {
    padding: 6px 8px;
    line-height: 0;
  }
  .achip.snd::before {
    display: none;
  }
  /* narrow phones: tighter chips so the row never spills off-screen */
  @media (max-width: 380px) {
    .achip {
      padding: 6px 6px 6px 15px;
      font-size: 11px;
    }
    .achip::before {
      left: 4px;
    }
    .autos {
      gap: 2px;
    }
    .controls {
      gap: 6px;
    }
    .controls :global(.btn) {
      padding: 9px 11px;
    }
  }
  .achip.on::before {
    background: var(--accent);
    box-shadow: none;
  }

  /* "complete hand but can't win" explainer — informational, not a button */
  .blocked {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    padding: 4px 12px 4px 8px;
    border-radius: 12px;
    background: #16231ef0;
    box-shadow: 0 6px 16px #0008;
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

  .hand {
    display: flex;
    gap: 4px;
    align-items: flex-end;
    justify-content: center;
    flex-wrap: wrap;
    align-content: center;
    width: 100%;
    row-gap: 0; /* rows are split by explicit .br cells, which carry the spacing */
    padding-bottom: 30px; /* pills under the last row */
  }
  /* an explicit row break (rows are packed in script so groups never straddle) */
  .br {
    flex-basis: 100%;
    height: 34px; /* = ROW_GAP: the group brackets + pills under the row above */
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
  .slot.gact :global(.tile) {
    box-shadow: 0 0 0 1px var(--gc), 0 6px 9px rgba(0, 0, 0, 0.45);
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














  .arm {
    flex: none;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 1.5px solid color-mix(in srgb, var(--gc) 70%, transparent);
    background: transparent;
    color: color-mix(in srgb, var(--gc) 75%, #fff);
    border-radius: 999px;
    font: 700 15px/1 'Hiragino Kaku Gothic ProN', 'Yu Gothic', 'Noto Sans CJK JP', 'Noto Sans SC', sans-serif;
    cursor: pointer;
    transition: background 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
  }
  .arm.on {
    border-color: var(--gc);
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
  /* ready to drop on the mat: a ring on the tile's rounded shape (a box-shadow:
     moving a filtered tile every frame was costly on phones) */
  .slot.armed :global(.tile) {
    box-shadow: 0 0 0 2px var(--accent), 0 10px 12px rgba(0, 0, 0, 0.5);
  }

  /* keyboard play: each tile's key, a small cap just under it */
  .kcap {
    position: absolute;
    left: 50%;
    bottom: -3px;
    transform: translate(-50%, 100%);
    z-index: 2;
    min-width: 16px;
    padding: 0 4px;
    border-radius: 4px;
    border: 1px solid color-mix(in srgb, var(--text) 30%, transparent);
    border-bottom-width: 2px;
    background: var(--panel-2, #222);
    color: var(--muted);
    font-size: 10px;
    font-weight: 800;
    line-height: 14px;
    text-align: center;
    pointer-events: none;
  }
  /* the keyboard's selected tile */
  .slot.kbsel :global(.tile) {
    box-shadow: 0 0 0 2px var(--gold), 0 6px 10px rgba(0, 0, 0, 0.4);
    transform: translateY(-6px);
  }
  /* can't be discarded right now (kuikae after a call) */
  .slot.nodisc :global(.tile) {
    filter: grayscale(0.7) brightness(0.72);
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
  /* your turn: the tray lights up */
  .handbar {
    transition: box-shadow 0.3s ease;
  }
  /* your turn: the top rule turns vermilion */
  .handbar.myturn::before {
    box-shadow: inset 0 1.5px 0 color-mix(in srgb, var(--accent) 80%, transparent);
    animation: yourturn 0.6s ease-out;
  }
  /* the moment your turn starts: one bright flash along the tray's edge */
  @keyframes yourturn {
    0% { box-shadow: inset 0 3px 0 #ffb39c, inset 0 30px 40px -14px color-mix(in srgb, var(--accent) 90%, transparent); }
  }

  /* a grouped tile inside a call preview keeps its group's underline */
  .ct.grouped {
    position: relative;
  }
  .ct.grouped::after {
    content: '';
    position: absolute;
    left: 1px;
    right: 1px;
    bottom: -5px;
    height: 3px;
    border-radius: 2px;
    background: var(--gc);
    box-shadow: 0 0 6px color-mix(in srgb, var(--gc) 60%, transparent);
  }

  /* trash group: on its way out — a little faded, grey bracket, bin pill */
  .slot.trash :global(.tile img) {
    filter: saturate(0.55) brightness(0.88);
  }
  .tpill {
    gap: 3px;
    padding: 0 7px 0 6px;
    color: #c9d3cf;
  }

  /* group pill: hangs under the group's bracket, centred on the group */
  .gpill {
    position: absolute;
    top: calc(100% + 9px);
    left: calc(var(--gw) / 2);
    transform: translateX(-50%);
    z-index: 3;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    padding: 0 3px 0 6px;
    border-radius: 999px;
    white-space: nowrap;
    background: #0c1a16f0;
    border: 1px solid color-mix(in srgb, var(--gc) 55%, transparent);
    font-size: 10.5px;
    font-weight: 800;
    color: #e4ece8;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    animation: pillin 0.2s cubic-bezier(0.2, 1.3, 0.4, 1) both;
  }
  .gpill.active {
    border-color: var(--gc);
    box-shadow: 0 0 10px color-mix(in srgb, var(--gc) 35%, transparent);
  }
  @keyframes pillin {
    from { opacity: 0; transform: translateX(-50%) translateY(-4px) scale(0.9); }
  }
  .gpill :global(.tile) {
    pointer-events: none;
  }
  .gpill .wants {
    display: inline-flex;
    gap: 1px;
  }
  .gpill b.dead {
    color: #ff8a8c;
  }
  .gpill .done {
    color: color-mix(in srgb, var(--gc) 75%, #fff);
    padding-right: 3px;
  }
  .gpill .yk,
  .gpill .vfu {
    display: grid;
    place-items: center;
    height: 16px;
    min-width: 16px;
    padding: 0 3px;
    border-radius: 999px;
    background: var(--gold);
    color: #241a05;
    font-size: 10px;
    font-weight: 800;
  }
  .gpill .arm {
    width: 18px;
    height: 18px;
    font-size: 11px;
    border-width: 1px;
  }
  .gpill .ungroup {
    width: 16px;
    height: 16px;
    font-size: 9px;
  }
  /* the course: the tile the coach means is ringed in your hand too (in a
     normal game a tapped tile is lit on the mat only) */
  .handbar.coach .slot :global(.tile.spot) {
    position: relative;
  }
  .handbar.coach .slot :global(.tile.spot)::after {
    content: '';
    position: absolute;
    inset: -3px;
    border-radius: 10%;
    box-shadow: 0 0 0 3px #ffe066, 0 0 14px 2px #ffe066;
    pointer-events: none;
    animation: coachpulse 1.2s ease-in-out infinite;
  }
  @keyframes coachpulse {
    50% { opacity: 0.45; }
  }
</style>
