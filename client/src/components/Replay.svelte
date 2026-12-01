<script lang="ts">
  // Step through the game that just ended, on the real table. The record comes
  // from the server once the game is over; the engine rebuilds every move.
  import { onMount } from 'svelte';
  import Table from './Table.svelte';
  import { Replay, type GameRecord } from '../lib/replay';
  import type { PlayerView } from '@mahjong/engine';

  export let tableId: string;
  export let startSeat = 0;
  export let onClose: () => void;

  let rp: Replay | null = null;
  let failed = '';
  let frame = 0;
  let seat = startSeat;
  let view: PlayerView | null = null;

  onMount(async () => {
    try {
      const res = await fetch(`/log/${tableId}.json`);
      if (!res.ok) throw new Error('This game is no longer on the server.');
      rp = new Replay((await res.json()) as GameRecord);
    } catch (e) {
      failed = (e as Error).message;
    }
  });

  $: if (rp) view = rp.view(frame, seat);
  $: last = rp ? rp.frames - 1 : 0;
  $: hand = rp ? rp.handOf(frame) : 0;

  const go = (f: number) => (frame = Math.max(0, Math.min(last, f)));
  const prevHand = () => rp && go(rp.handStarts[frame > rp.handStarts[hand]! ? hand : Math.max(0, hand - 1)]!);
  const nextHand = () => rp && go(rp.handStarts[hand + 1] ?? last);

  function key(e: KeyboardEvent) {
    if (e.key === 'ArrowRight') go(frame + 1);
    else if (e.key === 'ArrowLeft') go(frame - 1);
    else if (e.key === 'ArrowDown') nextHand();
    else if (e.key === 'ArrowUp') prevHand();
    else if (e.key === 'Escape') onClose();
    else return;
    e.preventDefault();
  }
</script>

<svelte:window on:keydown={key} />

{#if view && rp}
  <Table {view} review onNext={() => go(frame + 1)} onNewGame={onClose}>
    <div class="rctl" slot="controls" role="toolbar" aria-label="replay">
      <button class="rb" on:click={prevHand} disabled={frame === 0} aria-label="previous hand">⏮</button>
      <button class="rb" on:click={() => go(frame - 1)} disabled={frame === 0} aria-label="back one move">◀</button>
      <span class="pos">{frame}<i>/{last}</i></span>
      <button class="rb" on:click={() => go(frame + 1)} disabled={frame === last} aria-label="forward one move">▶</button>
      <button class="rb" on:click={nextHand} disabled={frame === last} aria-label="next hand">⏭</button>
      <!-- whose hand: one tap moves to the next seat -->
      <button class="sb" on:click={() => (seat = (seat + 1) % 4)} aria-label="show the next player's hand">
        <span class="eye">⟳</span><span class="nm">{rp.rec.names[seat]}</span>
      </button>
      <button class="rb x" on:click={onClose} aria-label="close replay">×</button>
    </div>
  </Table>
  {#if view.phase !== 'playing'}
    <!-- a result card covers the toolbar: keep a way out on top of it -->
    <button class="rb x float" on:click={onClose} aria-label="close replay">×</button>
  {/if}
{:else}
  <div class="loading">
    {#if failed}
      <p>{failed}</p>
      <button class="btn primary" on:click={onClose}>Back</button>
    {:else}
      <p>Loading the game…</p>
    {/if}
  </div>
{/if}

<style>
  .rctl {
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .rb {
    flex: none;
    min-width: 30px;
    height: 32px;
    padding: 0 4px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: transparent;
    color: var(--text);
    font-size: 13px;
    cursor: pointer;
  }
  .rb:disabled {
    opacity: 0.35;
  }
  .rb.x {
    margin-left: auto;
    font-size: 18px;
  }
  .rb.x.float {
    position: fixed;
    top: 10px;
    right: 10px;
    z-index: 30;
    background: var(--panel);
  }
  .pos {
    flex: none;
    min-width: 48px;
    text-align: center;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    font-size: 13px;
  }
  .pos i {
    font-style: normal;
    color: var(--muted);
    font-weight: 400;
  }
  .sb {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 96px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 32px;
    margin-left: 4px;
    padding: 0 9px;
    border: 0;
    border-radius: 8px;
    background: var(--text);
    color: var(--bg);
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
  }
  .sb .nm {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .eye {
    flex: none;
    font-size: 13px;
  }
  .loading {
    display: grid;
    place-items: center;
    gap: 12px;
    min-height: 100%;
    padding: 40px;
    color: var(--muted);
  }
</style>
