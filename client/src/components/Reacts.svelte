<script lang="ts">
  /**
   * Reacts on the mat. Flick anywhere on the mat to send one at once (up clap,
   * right laugh, down shocked, left angry); press and hold to open the ring of
   * stamps around your finger, slide to one and let go. Stamps others send land
   * on the mat by their seat.
   *
   * Lives inside the board and listens on it (its parent element). Gestures
   * that start on a button, or at the very edge of the screen (where phones
   * keep their own back swipe), are left alone.
   */
  import { onMount } from 'svelte';
  import ReactFace from './ReactFace.svelte';
  import { reacts } from '../lib/net';
  import { REACTS } from '@mahjong/shared';
  import { uiScale } from '../lib/ui';
  import { haptic } from '../lib/fx';

  /** your seat (stamps are placed relative to it) */
  export let you: number;
  /** send a react; returns false when over the rate. Null: watch only */
  export let onSend: ((r: number) => boolean) | null = null;
  /** the board's size (stamps stay inside it) */
  export let boardW = 0;
  export let boardH = 0;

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

  function down(e: PointerEvent) {
    if (!onSend || start || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if ((e.target as Element).closest('button, a, input, .overlay')) return;
    if (e.pointerType !== 'mouse' && (e.clientX < EDGE || e.clientX > innerWidth - EDGE)) return;
    start = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
    try {
      root.parentElement?.setPointerCapture(e.pointerId);
    } catch {
      /* not capturable: moves still arrive while over the board */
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

  function cancel(e: PointerEvent) {
    if (!start || e.pointerId !== start.id) return;
    clearHold();
    start = null;
    ring = null;
  }

  onMount(() => {
    const board = root.parentElement!;
    board.addEventListener('pointerdown', down);
    board.addEventListener('pointermove', move);
    board.addEventListener('pointerup', up);
    board.addEventListener('pointercancel', cancel);
    return () => {
      clearHold();
      board.removeEventListener('pointerdown', down);
      board.removeEventListener('pointermove', move);
      board.removeEventListener('pointerup', up);
      board.removeEventListener('pointercancel', cancel);
    };
  });

  // where a seat's stamp lands: just outside that seat's name plate on the
  // centre panel (always on screen, and it says whose stamp it is), toward
  // the plate's far end so the name itself stays readable
  const PLATE = ['b', 'r', 't', 'l'];
  function spot(seat: number, W: number, H: number, s: number) {
    const side = (seat - you + 4) % 4;
    const board = root?.parentElement?.getBoundingClientRect();
    const plate = root?.parentElement?.querySelector(`.pseat.${PLATE[side]}`)?.getBoundingClientRect();
    let x = W / 2;
    let y = H / 2;
    if (board && plate) {
      const cx = plate.left + plate.width / 2 - board.left;
      const cy = plate.top + plate.height / 2 - board.top;
      const out = s / 2 - s * 0.2; // mostly outside the plate, overlapping its edge a little
      if (side === 0) [x, y] = [cx + plate.width * 0.3, plate.bottom - board.top + out];
      else if (side === 2) [x, y] = [cx - plate.width * 0.3, plate.top - board.top - out];
      else if (side === 1) [x, y] = [plate.right - board.left + out, cy - plate.height * 0.3];
      else [x, y] = [plate.left - board.left - out, cy + plate.height * 0.3];
    }
    // never past the board's own edge
    const m = s / 2 + 2;
    return { x: Math.min(Math.max(x, m), W - m), y: Math.min(Math.max(y, m), H - m), side };
  }
  const TILT = [-7, 6, -4, 8];
</script>

<div class="reacts" bind:this={root} aria-live="polite">
  {#each $reacts as k (k.id)}
    {@const p = spot(k.seat, boardW, boardH, S)}
    <div class="stamp s{p.side}" style="left:{p.x}px;top:{p.y}px;--tilt:{TILT[(k.id + k.seat) % 4]}deg" role="img" aria-label={REACTS[k.r]}>
      <ReactFace r={k.r} size={S} />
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
  .reacts {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 6;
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
