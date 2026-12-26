<script lang="ts">
  /** /?players: the people you play with, their Elo and every game, from this device. */
  import Landscape from './Landscape.svelte';
  import Lines from './Lines.svelte';
  import Seal from './Seal.svelte';
  import { deleteGame, keyOf, ratings, restoreGame, START, type Played } from '../lib/players';

  let chosen: string | null = keyOf(localStorage.getItem('mahjong.name') ?? '');
  let show: 'elo' | 'points' = 'elo';
  /** the last game deleted, to put back */
  let gone: Played | null = null;
  let more = false;

  $: ({ players, games, change } = $ratings);
  $: me = players.find((p) => p.key === chosen) ?? players[0];
  // eight lines at most: whoever played most, and the one followed
  $: drawn = [...players].sort((a, b) => Number(b === me) - Number(a === me) || b.games - a.games).slice(0, 8);
  // everyone starts level, one step before their first game
  $: lines = drawn.map((p) => {
    const values = show === 'elo' ? p.elos : p.totals;
    const first = values.findIndex((v) => v !== null);
    const all: (number | null)[] = [null, ...values];
    all[first] = show === 'elo' ? START : 0;
    return { key: p.key, name: p.name, values: all };
  });
  const day = (at: string, year = false) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
  $: labels = ['Start', ...games.map((g, i) => `Game ${i + 1} · ${day(g.at)}`)];
  $: ticks = games.length > 1 ? [{ at: 1, text: day(games[0]!.at) }, { at: games.length, text: day(games[games.length - 1]!.at) }].filter((t, i, l) => !i || t.text !== l[0]!.text) : [];
  $: list = [...games].reverse();
  const signed = (n: number, d = 0) => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n).toFixed(d);
  const PLACES = ['1st', '2nd', '3rd', '4th'];
  $: most = me ? Math.max(1, ...me.places) : 1;
  $: rivals = me ? [...me.against].map(([k, v]) => ({ ...v, name: players.find((p) => p.key === k)?.name ?? k })).sort((a, b) => b.ahead + b.behind - (a.ahead + a.behind)) : [];
  const avg = (places: number[], n: number) => (places.reduce((a, c, i) => a + c * (i + 1), 0) / n).toFixed(2);
  const lastBy = (key: string) => {
    for (let i = games.length - 1; i >= 0; i--) {
      const c = change.get(games[i]!.id)?.get(key);
      if (c) return c.by;
    }
    return 0;
  };
  function drop(g: Played) {
    gone = g;
    deleteGame(g.id);
  }
</script>

{#if !games.length || !me}
  <Landscape />
  <div class="gate">
    <div class="card paper">
      <Seal text="一位" tone="gold" size={64} />
      <h1 class="serif">No games yet</h1>
      {#if gone}<button class="btn" on:click={() => gone && (restoreGame(gone), (gone = null))}>Undo</button>{/if}
      <a class="btn primary" href="./?physical">Keep the score</a>
      <a class="btn" href="./">Close</a>
    </div>
  </div>
{:else}
  <div class="page">
    <header>
      <h1 class="serif">Players</h1>
      {#if gone}<button class="btn small" on:click={() => gone && (restoreGame(gone), (gone = null))}>Undo</button>{/if}
      <a class="btn small" href="./">Close</a>
    </header>

    <section class="paper">
      <div class="seg" role="group" aria-label="Graph">
        <button class:on={show === 'elo'} aria-pressed={show === 'elo'} on:click={() => (show = 'elo')}>Elo</button>
        <button class:on={show === 'points'} aria-pressed={show === 'points'} on:click={() => (show = 'points')}>Points</button>
      </div>
      {#key show}
        <Lines {lines} {labels} {ticks} focus={me.key} base={show === 'elo' ? START : 0} format={show === 'elo' ? undefined : (n) => signed(n, 1)} axis={(n) => (show === 'elo' ? String(n) : n < 0 ? `−${-n}` : String(n))} height={220} title={show === 'elo' ? 'Elo, game by game' : 'Points won, game by game'} />
      {/key}
    </section>

    <section class="paper ranks">
      <div class="row head"><span></span><span></span><span>Games</span><span class="avg">Avg</span><span>Elo</span><span></span></div>
      {#each players as p, i (p.key)}
        {@const by = lastBy(p.key)}
        <button class="row" class:on={p === me} aria-pressed={p === me} on:click={() => (chosen = p.key)}>
          <span class="i serif">{i + 1}</span>
          <b class="serif">{p.name}</b>
          <span>{p.games}</span>
          <span class="avg">{avg(p.places, p.games)}</span>
          <strong class="serif">{Math.round(p.elo)}</strong>
          <em class:up={by > 0} class:down={by < 0}>{signed(by)}</em>
        </button>
      {/each}
    </section>

    <section class="paper one">
      <h2 class="serif">{me.name}</h2>
      <div class="places">
        {#each PLACES as label, i}
          <span>{label}</span>
          <span class="track"><i class:first={i === 0} style="width:{((me.places[i] ?? 0) / most) * 100}%"></i><b>{me.places[i]}</b></span>
        {/each}
      </div>
      <div class="facts">
        <span>Best Elo <b>{Math.round(me.peak)}</b></span>
        <span>Points <b>{signed(me.points, 1)}</b></span>
      </div>
      {#if rivals.length}
        <div class="vs">
          <span class="h"></span><span class="h">Ahead</span><span class="h">Behind</span>
          {#each rivals.slice(0, more ? undefined : 6) as r}
            <span class="n">{r.name}</span><b class:up={r.ahead > r.behind}>{r.ahead}</b><b class:down={r.behind > r.ahead}>{r.behind}</b>
          {/each}
        </div>
      {/if}
    </section>

    <h2 class="serif games">Games</h2>
    {#each list.slice(0, more ? undefined : 10) as g (g.id)}
      <section class="paper game">
        <div class="top">
          <span>{day(g.at, true)} · {g.where === 'online' ? 'online' : 'real table'}</span>
          <button aria-label="Delete the game of {day(g.at)}" on:click={() => drop(g)}>Delete</button>
        </div>
        {#each g.seats as s, i}
          {@const c = change.get(g.id)?.get(keyOf(s.name))}
          <div class="seat" class:on={keyOf(s.name) === me.key && !s.guest}>
            <span class="i serif">{i + 1}</span>
            <b>{s.name}</b>
            <span>{s.score.toLocaleString()}</span>
            <span>{signed(s.final, 1)}</span>
            <em class:up={c && c.by > 0} class:down={c && c.by < 0}>{c && !s.guest ? signed(c.by) : ''}</em>
          </div>
        {/each}
      </section>
    {/each}
    {#if !more && (list.length > 10 || rivals.length > 6)}<button class="btn all" on:click={() => (more = true)}>Show all</button>{/if}
  </div>
{/if}

<style>
  .gate {
    position: relative;
    z-index: 1;
    height: 100%;
    overflow-y: auto;
    display: flex;
    padding: 16px;
  }
  .card {
    display: grid;
    justify-items: center;
    gap: 10px;
    width: 100%;
    max-width: 360px;
    margin: auto;
    padding: 28px;
    border-radius: 18px;
    text-align: center;
  }
  .card h1 {
    margin: 4px 0 10px;
    font-size: 28px;
  }
  .card .btn {
    width: 100%;
    padding: 12px;
    text-decoration: none;
  }
  .page {
    position: relative;
    z-index: 1;
    height: 100%;
    overflow-y: auto;
    padding: max(12px, env(safe-area-inset-top)) max(12px, calc((100% - 600px) / 2)) max(20px, env(safe-area-inset-bottom));
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 10px;
  }
  header h1 {
    flex: 1;
    margin: 0;
    font-size: 24px;
    font-weight: 800;
  }
  .btn.small {
    display: grid;
    place-items: center;
    padding: 0 14px;
    min-height: 44px;
    font-size: 14px;
    text-decoration: none;
    box-shadow: none;
  }
  section {
    margin-bottom: 10px;
    padding: 12px;
    border-radius: 12px;
    box-shadow: none;
  }
  h2 {
    margin: 0 0 10px;
    font-size: 19px;
    font-weight: 800;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  h2.games {
    margin: 18px 0 8px;
  }
  .seg {
    display: inline-flex;
    margin-bottom: 8px;
    border: 1px solid var(--line);
    border-radius: 9px;
    overflow: hidden;
  }
  .seg button {
    min-width: 72px;
    min-height: 40px;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 14px;
    font-weight: 600;
  }
  .seg button + button {
    border-left: 1px solid var(--line);
  }
  .seg button.on {
    background: var(--panel-2);
    color: var(--text);
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .ranks {
    padding: 4px 0;
  }
  .row {
    display: grid;
    grid-template-columns: 20px minmax(0, 1fr) 46px 42px 50px 34px;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-height: 48px;
    padding: 0 12px;
    border: 0;
    border-top: 1px solid var(--line);
    background: none;
    color: var(--muted);
    font-size: 13.5px;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .row.head {
    min-height: 30px;
    border: 0;
    font-size: 11.5px;
  }
  .row b {
    color: var(--text);
    font-size: 16.5px;
    text-align: left;
  }
  .row strong {
    color: var(--text);
    font-size: 17px;
  }
  .row.on {
    background: var(--panel-2);
    box-shadow: inset 3px 0 0 var(--accent);
  }
  b {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  em {
    font-style: normal;
    font-weight: 700;
  }
  .up {
    color: var(--good);
  }
  .down {
    color: var(--bad);
  }
  @media (max-width: 359px) {
    .row { grid-template-columns: 18px minmax(0, 1fr) 42px 46px 32px; }
    .avg { display: none; }
  }
  .places {
    display: grid;
    grid-template-columns: 30px minmax(0, 1fr);
    align-items: center;
    gap: 6px 8px;
    color: var(--muted);
    font-size: 13px;
  }
  .track {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-right: 30px;
  }
  .track i {
    height: 14px;
    border-radius: 0 4px 4px 0;
    background: color-mix(in srgb, var(--muted) 62%, var(--panel));
  }
  .track i.first {
    background: var(--gold);
  }
  .track b {
    overflow: visible;
    color: var(--text);
    font-variant-numeric: tabular-nums;
  }
  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 20px;
    margin-top: 14px;
    color: var(--muted);
    font-size: 13.5px;
  }
  .facts b {
    color: var(--text);
  }
  .vs {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 60px 60px;
    gap: 7px 6px;
    margin-top: 14px;
    padding-top: 10px;
    border-top: 1px solid var(--line);
    font-size: 14px;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .vs .h {
    color: var(--muted);
    font-size: 11.5px;
  }
  .vs .n {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
  }
  .game {
    padding: 2px 12px 10px;
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: var(--muted);
    font-size: 12.5px;
  }
  .top button {
    min-height: 40px;
    padding: 0 0 0 16px;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 12.5px;
  }
  .seat {
    display: grid;
    grid-template-columns: 16px minmax(0, 1fr) auto 52px 34px;
    gap: 8px;
    padding: 3px 0;
    color: var(--muted);
    font-size: 13.5px;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .seat b {
    font-weight: 500;
    color: var(--text);
    text-align: left;
  }
  .seat.on b {
    font-weight: 800;
  }
  .all {
    width: 100%;
    padding: 12px;
    box-shadow: none;
  }
</style>
