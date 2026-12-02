<script lang="ts">
  /**
   * Reacts. Flick anywhere on the mat to send one at once (up love, right
   * laugh, down shocked, left angry); press and hold to open the ring of stamps
   * around your finger, slide to one and let go. The same works on the result
   * card; on one that scrolls, up and down flicks scroll it, so there it's
   * sideways flicks or the ring.
   *
   * Stamps land by the sender's name: by their plate on the centre panel, or
   * by their row on the result card while it is up — above it, never under.
   *
   * Lives inside the board and listens on the table around it. Gestures that
   * start on a button, or at the very edge of the screen (where phones keep
   * their own back swipe), are left alone.
   */
  import { onMount, onDestroy } from 'svelte';
  import { get } from 'svelte/store';
  import ReactFace from './ReactFace.svelte';
  import { reacts } from '../lib/net';
  import { REACTS } from '@mahjong/shared';
  import { uiScale } from '../lib/ui';
  import { haptic } from '../lib/fx';

  /** your seat (stamps are placed relative to it), and everyone's names */
  export let you: number;
  export let names: string[] = [];
  /** send a react; returns false when over the rate. Null: watch only */
  export let onSend: ((r: number) => boolean) | null = null;

  const EDGE = 24; // px at the screen's sides where gestures are the phone's
  const FLICK_PX = 40; // a flick travels at least this far…
  const FLICK_MS = 320; // …within this long
  const HOLD_MS = 260; // a still press this long opens the ring
  const PICK_PX = 26; // in the ring, this far from the centre picks a stamp
  const STILL_PX = 12;

  let root: HTMLElement;
  let ring: { x: number; y: number; pick: number | null; flash: boolean } | null = null;
  let start: { id: number; x: number; y: number; t: number } | null = null;
  let holdTimer: ReturnType<typeof setTimeout> | null = null;

  $: S = Math.round(46 * $uiScale);
  $: SR = Math.round(34 * $uiScale); // on the result card, by a row
  $: R = Math.round(58 * $uiScale); // ring radius
  $: RS = Math.round(44 * $uiScale); // ring stamp size

  /** the direction of a vector: 0 up, 1 right, 2 down, 3 left */
  const dirOf = (dx: number, dy: number) => (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy < 0 ? 0 : 2);
  const OFF = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ] as const;

  function clearHold() {
    if (holdTimer) clearTimeout(holdTimer);
    holdTimer = null;
  }

  /** the ring centre, kept far enough from the screen's edges to show whole */
  function ringAt(x: number, y: number) {
    const m = R + RS / 2 + 4;
    return {
      x: Math.min(Math.max(x, m), innerWidth - m),
      y: Math.min(Math.max(y, m), innerHeight - m),
    };
  }

  function send(r: number) {
    if (onSend?.(r)) haptic(12);
  }

  /** the [data-tap] control a press began on */
  let tapEl: Element | null = null;
  function down(e: PointerEvent) {
    if (!onSend || start || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const el = e.target as Element;
    // a control on the table (a button, the host's tappable name plates) keeps its click;
    // a [data-tap] one (a yaku line on the result card) still holds and flicks, and gets a plain tap
    if (el.closest('button, a, input, [role="button"]:not([aria-disabled="true"]):not([data-tap])') || !(el.closest('.board') || el.closest('.overlay'))) return;
    tapEl = el.closest('[data-tap]');
    if (e.pointerType !== 'mouse' && (e.clientX < EDGE || e.clientX > innerWidth - EDGE)) return;
    start = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
    try {
      scope?.setPointerCapture(e.pointerId);
    } catch {
      /* not capturable: moves still arrive while over the table */
    }
    clearHold();
    holdTimer = setTimeout(() => {
      if (start) ring = { ...ringAt(start.x, start.y), pick: null, flash: false };
    }, HOLD_MS);
  }

  function move(e: PointerEvent) {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const d = Math.hypot(dx, dy);
    if (!ring) {
      if (d > STILL_PX) clearHold(); // moving: a flick (or nothing), not a hold
      return;
    }
    const pick = d >= PICK_PX ? dirOf(dx, dy) : null;
    if (pick !== ring.pick) {
      ring = { ...ring, pick };
      if (pick !== null) haptic(6);
    }
  }

  function up(e: PointerEvent) {
    if (!start || e.pointerId !== start.id) return;
    clearHold();
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const quick = performance.now() - start.t <= FLICK_MS;
    start = null;
    const tap = tapEl;
    tapEl = null;
    // the pointer was captured, so the tapped control never saw its click: hand it one
    if (tap && !ring && quick && Math.hypot(dx, dy) < STILL_PX) tap.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    if (ring) {
      const pick = ring.pick;
      ring = null;
      if (pick !== null) send(pick);
    } else if (quick && Math.hypot(dx, dy) >= FLICK_PX) {
      const r = dirOf(dx, dy);
      send(r);
      // show where that flick lives: the ring flashes with it picked
      const at = ringAt(e.clientX - dx, e.clientY - dy);
      ring = { ...at, pick: r, flash: true };
      setTimeout(() => {
        if (ring?.flash) ring = null;
      }, 380);
    }
  }

  // A result card that scrolls lets the browser pan it up and down (touch-action
  // pan-y): there, sideways flicks still react, and a hold opens the ring —
  // from then on the finger moves the pick, not the card.
  function touchMove(e: TouchEvent) {
    if (ring && !ring.flash && e.cancelable) e.preventDefault();
  }
  // a long press must not open the phone's own menu over the ring
  function contextMenu(e: Event) {
    if (start || ring) e.preventDefault();
  }

  function cancel(e: PointerEvent) {
    if (!start || e.pointerId !== start.id) return;
    clearHold();
    start = null;
    ring = null;
  }

  // Stamps follow their anchor while they're up: the result card slides in and
  // may scroll, a phone may turn. One frame tick while any stamp is shown.
  let frame = 0;
  let raf = 0;
  $: if ($reacts.length && !raf && typeof requestAnimationFrame !== 'undefined') follow();
  function follow() {
    raf = requestAnimationFrame(() => {
      raf = 0;
      frame++;
      if (get(reacts).length) follow();
    });
  }
  onDestroy(() => {
    if (raf) cancelAnimationFrame(raf);
  });

  // the table: the board (our parent) and the result card beside it
  let scope: HTMLElement | null = null;
  onMount(() => {
    const el = root.parentElement!.parentElement ?? root.parentElement!;
    scope = el;
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', cancel);
    el.addEventListener('touchmove', touchMove, { passive: false });
    el.addEventListener('contextmenu', contextMenu);
    return () => {
      clearHold();
      el.removeEventListener('touchmove', touchMove);
      el.removeEventListener('contextmenu', contextMenu);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', cancel);
    };
  });

  // where a seat's stamp lands (screen coordinates):
  // - the result card is up: by the end of that seat's name on it;
  // - otherwise just outside its plate on the centre panel (always on screen,
  //   and it says whose stamp it is), toward the plate's far end so the name
  //   stays readable
  const PLATE = ['b', 'r', 't', 'l'];
  function spot(seat: number, s: number, sr: number, _frame: number) {
    const side = (seat - you + 4) % 4;
    const name = scope?.querySelector(`.overlay [data-seat="${seat}"] .rname`) as HTMLElement | null;
    let x = innerWidth / 2;
    let y = innerHeight / 2;
    let size = s;
    let caption = false;
    if (name) {
      // just past the end of the name's text (its box is wider: the cell)
      const range = document.createRange();
      range.selectNodeContents(name);
      const r = range.getBoundingClientRect();
      size = sr;
      // the row scrolled out of sight (or under the sticky button): along the
      // top of the screen instead, with the sender's name under the stamp
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !name.contains(hit)) {
        caption = true;
        x = innerWidth * (0.2 + 0.2 * side);
        y = 12 + sr / 2;
      } else {
        x = r.right + sr * 0.6;
        y = r.top + r.height * 0.45;
      }
    } else {
      const plate = scope?.querySelector(`.board .pseat.${PLATE[side]}`)?.getBoundingClientRect();
      if (plate) {
        const cx = plate.left + plate.width / 2;
        const cy = plate.top + plate.height / 2;
        const out = s / 2 - s * 0.2; // mostly outside the plate, overlapping its edge a little
        if (side === 0) [x, y] = [cx + plate.width * 0.3, plate.bottom + out];
        else if (side === 2) [x, y] = [cx - plate.width * 0.3, plate.top - out];
        else if (side === 1) [x, y] = [plate.right + out, cy - plate.height * 0.3];
        else [x, y] = [plate.left - out, cy + plate.height * 0.3];
      }
    }
    // never off the screen
    const m = size / 2 + 2;
    return { x: Math.min(Math.max(x, m), innerWidth - m), y: Math.min(Math.max(y, m), innerHeight - m), side, size, caption };
  }
  const TILT = [-7, 6, -4, 8];
</script>

<div class="reacts" bind:this={root} aria-live="polite">
  {#each $reacts as k (k.id)}
    {@const p = spot(k.seat, S, SR, frame)}
    <div class="stamp s{p.side}" style="left:{p.x}px;top:{p.y}px;--tilt:{TILT[(k.id + k.seat) % 4]}deg" role="img" aria-label={REACTS[k.r]}>
      <ReactFace r={k.r} size={p.size} />
      {#if p.caption}<span class="who">{names[k.seat] ?? ''}</span>{/if}
    </div>
  {/each}
</div>

{#if ring}
  <div class="ring" class:flash={ring.flash} class:picking={ring.pick !== null} style="left:{ring.x}px;top:{ring.y}px">
    <i class="disc" style="--d:{2 * R + RS}px"></i>
    <i class="hub"></i>
    {#each REACTS as name, r}
      <div class="opt" class:on={ring.pick === r} style="--dx:{(OFF[r]?.[0] ?? 0) * R}px;--dy:{(OFF[r]?.[1] ?? 0) * R}px" role="img" aria-label={name}>
        <ReactFace {r} size={RS} />
      </div>
    {/each}
  </div>
{/if}

<style>
  /* over the whole table, the result card included (it is z-index 20) */
  .reacts {
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 30;
  }
  .stamp {
    position: absolute;
    translate: -50% -50%;
    filter: drop-shadow(0 6px 10px #0000008c);
    /* stamped down from above, held, then lifted off */
    animation:
      stamp 0.34s cubic-bezier(0.25, 1.6, 0.45, 1) both,
      lift 0.32s 1.9s ease-in forwards;
  }
  .who {
    position: absolute;
    left: 50%;
    top: 100%;
    translate: -50% 2px;
    max-width: 22vw;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    font-weight: 800;
    color: #f2e8d4;
    text-shadow: 0 1px 3px #000;
  }
  @keyframes stamp {
    0% { opacity: 0; transform: rotate(calc(var(--tilt) * 2.5)) scale(1.9); }
    55% { opacity: 1; transform: rotate(var(--tilt)) scale(0.92); }
    100% { opacity: 1; transform: rotate(var(--tilt)) scale(1); }
  }
  @keyframes lift {
    to { opacity: 0; transform: rotate(var(--tilt)) scale(0.85) translateY(-8px); }
  }

  .ring {
    position: fixed;
    width: 0;
    height: 0;
    z-index: 60;
    pointer-events: none;
  }
  /* a soft shade behind the ring, so the stamps read over a busy table */
  .disc {
    position: absolute;
    left: calc(var(--d) / -2);
    top: calc(var(--d) / -2);
    width: var(--d);
    height: var(--d);
    border-radius: 50%;
    background: #0d0a0799;
    animation: grow 0.16s ease-out both;
  }
  .hub {
    position: absolute;
    left: -9px;
    top: -9px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    border: 2px solid #f2e8d4cc;
    animation: grow 0.16s ease-out both;
  }
  .opt {
    position: absolute;
    left: 0;
    top: 0;
    translate: calc(-50% + var(--dx)) calc(-50% + var(--dy));
    filter: drop-shadow(0 4px 8px #0000009c);
    transition: scale 0.12s ease, opacity 0.12s ease;
    animation: pop 0.18s cubic-bezier(0.3, 1.5, 0.5, 1) both;
  }
  .picking .opt:not(.on) {
    opacity: 0.45;
    scale: 0.85;
  }
  .opt.on {
    scale: 1.22;
  }
  .flash {
    animation: fade 0.38s ease-in forwards;
  }
  @keyframes pop {
    from { opacity: 0; translate: -50% -50%; scale: 0.4; }
  }
  @keyframes grow {
    from { scale: 0.3; opacity: 0; }
  }
  @keyframes fade {
    0%, 45% { opacity: 1; }
    100% { opacity: 0; }
  }
  @media (prefers-reduced-motion: reduce) {
    .stamp {
      animation: lift 0.3s 1.9s ease-in forwards;
      transform: rotate(var(--tilt));
    }
    .opt, .hub, .disc {
      animation: none;
    }
  }
</style>
