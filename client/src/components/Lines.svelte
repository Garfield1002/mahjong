<script lang="ts">
  /**
   * One line per player over time (scores round by round, ratings game by
   * game). One player is in vermilion, the rest in grey, each named at the end
   * of their line; the crosshair reads everyone's value at that moment.
   */
  export let lines: { key: string; name: string; values: (number | null)[] }[];
  /** what each point is called */
  export let labels: string[];
  /** the ticks under the chart: where, and what they say */
  export let ticks: { at: number; text: string }[] = [];
  export let focus: string | null = null;
  export let format: (n: number) => string = (n) => Math.round(n).toLocaleString();
  export let axis: (n: number) => string = format;
  /** where everybody starts */
  export let base: number | null = null;
  export let height = 180;
  export let title: string;

  let W = 320;
  const TOP = 10, BOTTOM = 22, LINE = 15;
  $: n = labels.length;
  $: all = [...lines.flatMap((l) => l.values.filter((v): v is number => v !== null)), ...(base === null ? [] : [base])];
  $: step = nice((Math.max(...all) - Math.min(...all) || 1) / 3);
  $: lo = Math.floor(Math.min(...all) / step) * step;
  $: hi = Math.max(lo + step, Math.ceil(Math.max(...all) / step) * step);
  $: grid = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  $: left = Math.max(...grid.map((g) => axis(g).length)) * 6.5 + 10;
  $: right = Math.min(W * 0.28, Math.max(...lines.map((l) => wide(l.name)), 14) + 18);
  const pen = document.createElement('canvas').getContext('2d');
  /** a name's width, in the bold it takes when followed */
  function wide(s: string): number {
    if (!pen) return s.length * 8;
    pen.font = `700 12.5px ${getComputedStyle(document.body).fontFamily}`;
    return pen.measureText(s).width;
  }
  function fit(s: string, room: number): string {
    if (wide(s) <= room) return s;
    const ch = [...s];
    while (ch.length > 1 && wide(`${ch.join('')}…`) > room) ch.pop();
    return `${ch.join('')}…`;
  }
  $: x = (i: number) => left + (n > 1 ? (i / (n - 1)) * (W - left - right) : (W - left - right) / 2);
  $: y = (v: number) => TOP + (1 - (v - lo) / (hi - lo)) * (height - TOP - BOTTOM);
  $: ordered = [...lines].sort((a, b) => Number(a.key === focus) - Number(b.key === focus));

  function nice(raw: number): number {
    const p = 10 ** Math.floor(Math.log10(raw));
    return ([1, 2, 5, 10].find((m) => m * p >= raw) ?? 10) * p;
  }
  const path = (values: (number | null)[], X: typeof x, Y: typeof y) => {
    let d = '';
    values.forEach((v, i) => v !== null && (d += `${d ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`));
    return d;
  };
  const lastOf = (l: { values: (number | null)[] }) => l.values[l.values.length - 1] ?? 0;

  /** names at the line ends, moved apart where they would touch */
  $: names = (() => {
    const at = lines.map((l) => ({ l, end: y(lastOf(l)), y: y(lastOf(l)) })).sort((a, b) => a.end - b.end);
    for (let i = 1; i < at.length; i++) at[i]!.y = Math.max(at[i]!.y, at[i - 1]!.y + LINE);
    let floor = height - BOTTOM + 4;
    for (let i = at.length - 1; i >= 0; i--) (at[i]!.y = Math.min(at[i]!.y, floor)), (floor = at[i]!.y - LINE);
    return at;
  })();

  // ---- the crosshair ----
  let at: number | null = null;
  let svg: SVGSVGElement;
  function point(e: PointerEvent) {
    const r = svg.getBoundingClientRect();
    // a zoomed card (big screens) is measured in screen pixels
    const px = ((e.clientX - r.left) / r.width) * W;
    at = Math.max(0, Math.min(n - 1, Math.round(((px - left) / Math.max(1, W - left - right)) * (n - 1))));
  }
  function key(e: KeyboardEvent) {
    const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (e.key === 'Escape') at = null;
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    at = Math.max(0, Math.min(n - 1, (at ?? n - 1) + by));
  }
  let tipW = 0;
  $: tipX = at === null ? 0 : Math.max(0, Math.min(W - tipW, x(at) < W / 2 ? x(at) + 12 : x(at) - 12 - tipW));
  $: if (at !== null && at >= n) at = null;
  $: read = at === null ? [] : lines.map((l) => ({ l, v: l.values[at!] ?? null })).filter((r): r is { l: (typeof lines)[number]; v: number } => r.v !== null).sort((a, b) => b.v - a.v);
</script>

<!-- svelte-ignore a11y-no-noninteractive-tabindex a11y-no-noninteractive-element-interactions -->
<div class="chart" bind:clientWidth={W} tabindex="0" role="group" aria-label={title} on:keydown={key} on:blur={() => (at = null)}>
  <svg bind:this={svg} viewBox="0 0 {W} {height}" {height} aria-hidden="true" on:pointermove={point} on:pointerdown={point} on:pointerleave={() => (at = null)}>
    {#each grid as g}
      <line class="grid" x1={left} x2={W - right} y1={y(g)} y2={y(g)} />
      <text class="tick" x={left - 6} y={y(g) + 4} text-anchor="end">{axis(g)}</text>
    {/each}
    {#each ticks as t}<text class="tick" x={x(t.at)} y={height - 5} text-anchor={t.at === 0 ? 'start' : t.at === n - 1 ? 'end' : 'middle'}>{t.text}</text>{/each}
    {#if base !== null}<line class="base" x1={left} x2={W - right} y1={y(base)} y2={y(base)} />{/if}
    {#if at !== null}<line class="cross" x1={x(at)} x2={x(at)} y1={TOP} y2={height - BOTTOM} />{/if}
    {#each ordered as l (l.key)}
      <g class:on={l.key === focus}>
        <path d={path(l.values, x, y)} pathLength="1" />
        <circle cx={x(n - 1)} cy={y(lastOf(l))} r="4" />
        {#if at !== null && l.values[at] != null}<circle cx={x(at)} cy={y(l.values[at] ?? 0)} r="4" />{/if}
      </g>
    {/each}
    {#each names as m (m.l.key)}
      {#if Math.abs(m.y - m.end) > 3}<line class="lead" x1={W - right + 5} x2={W - right + 11} y1={m.end} y2={m.y} />{/if}
      <text class="name" class:on={m.l.key === focus} x={W - right + 13} y={m.y + 4}>{fit(m.l.name, right - 14)}</text>
    {/each}
  </svg>
  {#if at !== null && read.length}
    <div class="tip" role="status" bind:offsetWidth={tipW} style="left:{tipX}px">
      <span class="when">{labels[at]}</span>
      {#each read as r (r.l.key)}<span class="r" class:on={r.l.key === focus}><i></i><b>{format(r.v)}</b><span>{r.l.name}</span></span>{/each}
    </div>
  {/if}
</div>

<style>
  .chart {
    position: relative;
    width: 100%;
    min-width: 0;
    border-radius: 6px;
    text-align: left;
  }
  .chart:focus {
    outline: none;
  }
  .chart:focus-visible {
    outline: 1px solid var(--muted);
  }
  svg {
    display: block;
    width: 100%;
    touch-action: pan-y;
  }
  .grid {
    stroke: var(--line);
    stroke-width: 1;
  }
  .base {
    stroke: var(--muted);
    stroke-width: 1.5;
    stroke-dasharray: 6 4;
    opacity: 0.6;
  }
  .cross {
    stroke: var(--muted);
    stroke-width: 1;
  }
  .lead {
    stroke: var(--muted);
    stroke-width: 1;
    opacity: 0.6;
  }
  .tick {
    fill: var(--muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  .name {
    fill: var(--muted);
    font-size: 12.5px;
  }
  .name.on {
    fill: var(--text);
    font-weight: 700;
  }
  path {
    fill: none;
    stroke: color-mix(in srgb, var(--muted) 62%, var(--panel));
    stroke-width: 2;
    stroke-linejoin: round;
    stroke-linecap: round;
    stroke-dasharray: 1;
    animation: ink 0.9s ease-out both;
  }
  /* drawn like a brush stroke, left to right */
  @keyframes ink {
    from { stroke-dashoffset: 1; }
    to { stroke-dashoffset: 0; }
  }
  circle {
    fill: color-mix(in srgb, var(--muted) 62%, var(--panel));
    stroke: var(--panel);
    stroke-width: 2;
  }
  .on path {
    stroke: var(--accent);
    stroke-width: 2.5;
  }
  .on circle {
    fill: var(--accent);
  }
  .r span {
    max-width: 120px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tip {
    position: absolute;
    top: 4px;
    z-index: 2;
    display: grid;
    gap: 2px;
    padding: 7px 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--panel-2);
    color: var(--text);
    font-size: 12.5px;
    pointer-events: none;
    white-space: nowrap;
  }
  .when {
    color: var(--muted);
    font-size: 11.5px;
  }
  .r {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--muted);
  }
  .r b {
    color: var(--text);
    font-variant-numeric: tabular-nums;
  }
  .r i {
    width: 10px;
    height: 2px;
    background: color-mix(in srgb, var(--muted) 62%, var(--panel));
  }
  .r.on i {
    background: var(--accent);
  }
  @media (prefers-reduced-motion: reduce) {
    path { animation: none; }
  }
</style>
