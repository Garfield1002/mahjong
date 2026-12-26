<script lang="ts">
  import { BASE } from '../lib/base';
  /**
   * The moment on the table before the card, sized to what happened:
   *  - a riichi or a plain win: a torn strip of washi swept across (立直 / 栄和
   *    / 自摸);
   *  - mangan and up: the strip holds longer and a gold seal with the limit
   *    (満貫, 跳満, 倍満, 三倍満) is stamped onto it, bigger for the bigger ones;
   *  - a yakuman: its own scene. The table goes dark, a hanging scroll unrolls,
   *    an ink circle forms, 役満 is brushed in, its name lands as a seal, gold
   *    leaf drifts down and the hand is laid out tile by tile.
   */
  import { CUTIN_MS, cutin } from '../lib/fx';
  import Seal from './Seal.svelte';
  import Tile from './Tile.svelte';

  // fetch the paper now: a first riichi mustn't sweep across bare, waiting for it
  if (typeof Image !== 'undefined') for (const f of ['torn.svg', 'torn-mine.svg', 'enso.svg']) new Image().src = `${BASE}art/${f}`;

  const KANJI = { riichi: '立直', ron: '栄和', tsumo: '自摸' } as const;
  const LIMIT_KANJI: Record<string, string> = { Mangan: '満貫', Haneman: '跳満', Baiman: '倍満', Sanbaiman: '三倍満' };

  $: c = $cutin;
  $: ms = c ? CUTIN_MS[c.tier] : 0;
  $: lk = c?.limit ? LIMIT_KANJI[c.limit] : undefined;
  // the yakuman's hand: as big as the scroll allows
  $: tiles = c?.yakuman?.tiles ?? [];
  $: tileW = Math.max(16, Math.min(44, Math.floor(((typeof innerWidth === 'number' ? (across ? Math.min(innerHeight * 0.88, 560) : innerWidth >= 1000 ? Math.min(innerWidth * 0.7, 680) : Math.min(innerWidth * 0.88, 560)) : 400) - 40) / Math.max(1, tiles.length)) - 2));
  $: wide = typeof innerWidth === 'number' && innerWidth >= 1000 && innerHeight >= 640;
  $: nameKanji = c?.yakuman?.kanji.join('・') ?? '';
  // turned to face its player: the frame swaps its sides, and the scroll fits the way it now runs
  $: across = !!c?.turn && c.turn % 180 !== 0;
  $: tight = c?.turn !== undefined && (across ? innerHeight : innerWidth) < 480;
  $: frame = c?.turn === undefined ? '' : `;--fit:${Math.min(1, ((across ? innerWidth : innerHeight) - 16) / (c.yakuman?.tiles.length ? 520 : 440))};transform:translate(-50%,-50%) rotate(${c.turn}deg)`;
  // gold leaf: a few flakes, each its own path
  const LEAF = Array.from({ length: 16 }, (_, i) => ({
    x: (i * 37 + 11) % 100,
    d: (i * 53) % 900,
    r: (i * 71) % 360,
    s: 5 + ((i * 29) % 9),
    drift: ((i * 43) % 60) - 30,
  }));
</script>

{#if c}
  {#key c.id}
    {#if c.tier === 3 && c.yakuman}
      <div class="yakuman" class:mine={c.you} class:turned={c.turn !== undefined} class:across style={`--d:${ms}ms${frame}`} aria-live="polite" aria-label="Yakuman: {[...c.yakuman.names, c.name].join(', ')}">
        <div class="night"></div>
        <div class="scroll">
          <div class="leaf" aria-hidden="true">
            {#each LEAF as f}<i style="left:{f.x}%;--r:{f.r}deg;--s:{f.s}px;--dx:{f.drift}px;animation-delay:calc(var(--d) * 0.3 + {f.d}ms)"></i>{/each}
          </div>
          <div class="mark">
            <img class="enso" src="{BASE}art/enso.svg" alt="" />
            <span class="big">役満</span>
          </div>
          {#if nameKanji}
            <!-- one entered by hand has no name -->
            <div class="named">
              {#if nameKanji.length <= 4}
                <Seal text={nameKanji} tone="gold" size={wide ? 124 : 92} slam delay={Math.round(ms * 0.36)} />
              {:else}
                <span class="kname">{nameKanji}</span>
              {/if}
              <span class="ename">{c.yakuman.names.join(' · ')}</span>
            </div>
          {/if}
          <div class="who2">
            <b>{c.name}</b>
            <span>{c.kind}{#if c.from}<i>off {c.from}</i>{/if}</span>
          </div>
          <div class="hand">
            {#each tiles as t, i (i)}
              <span class="t" class:win={t.win} style="animation-delay:calc(var(--d) * 0.5 + {i * 70}ms)"><Tile kind={t.kind} red={t.red} size={tileW} /></span>
            {/each}
          </div>
        </div>
      </div>
    {:else}
      <div class="cutin" class:mine={c.you} class:t1={c.tier === 1} class:t2={c.tier === 2} class:tight class:many={c.names} class:turned={c.turn !== undefined} class:across style={`--d:${ms}ms${frame}`} aria-live="polite">
        <div class="dim"></div>
        <div class="strip">
          <span class="kanji">
            {KANJI[c.kind]}
            {#if lk}
              <span class="lseal"><Seal text={lk} tone="gold" size={c.tier === 2 ? 84 : 68} slam delay={Math.round(ms * 0.3)} /></span>
            {/if}
          </span>
          <span class="who">
            {#each c.names ?? [c.name] as n}<span class="name">{n}</span>{/each}
            <span class="word">{c.kind}{#if c.from}<i>off {c.from}</i>{/if}</span>
            {#if c.hand}<span class="hname">{c.hand}</span>{/if}
          </span>
        </div>
      </div>
    {/if}
  {/key}
{/if}

<!-- Performance: everything here animates only transform/opacity (GPU), and the
     torn washi and the enso are pre-baked images. Live SVG filters on moving
     elements stalled phones on the first frame. -->
<style>
  .cutin,
  .yakuman {
    position: fixed;
    inset: 0;
    z-index: 60;
    pointer-events: none;
    display: grid;
    align-content: center;
    overflow: hidden;
  }
  .turned {
    inset: auto;
    left: 50%;
    top: 50%;
    width: 100vw;
    height: 100vh;
    overflow: visible;
  }
  .turned.across {
    width: 100vh;
    height: 100vw;
  }
  .turned .strip {
    margin-top: 0;
  }
  .turned.across .who {
    max-width: min(48vh, 440px);
  }
  .turned.across .name {
    max-width: 48vh;
  }
  .many .name {
    font-size: 20px;
    line-height: 1.15;
  }
  .cutin .word,
  .hname {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .turned.tight .strip {
    gap: 26px;
  }
  .turned.tight .kanji {
    font-size: 78px;
  }
  .turned .scroll {
    zoom: var(--fit);
  }
  .turned.across .scroll {
    width: min(88vh, 560px);
  }
  /* the table dims while the strip passes */
  .dim {
    position: absolute;
    inset: 0;
    background: #000;
    opacity: 0;
    animation: dim var(--d) ease both;
  }
  @keyframes dim {
    18%, 75% { opacity: 0.48; }
  }
  .t1 .dim,
  .t2 .dim {
    animation-name: dimmer;
  }
  @keyframes dimmer {
    14%, 82% { opacity: 0.6; }
  }
  /* a torn strip of washi swept across the table */
  .strip {
    position: relative;
    margin: -12vh -30px 0;
    height: 150px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 18px;
    background: url('/art/torn.svg') center / 100% 100% no-repeat;
    will-change: transform;
    animation: sweep var(--d) cubic-bezier(0.7, 0, 0.2, 1) both;
  }
  .mine .strip {
    background-image: url('/art/torn-mine.svg');
  }
  @keyframes sweep {
    0% { transform: translateX(-110%) rotate(-4deg); }
    22% { transform: translateX(0) rotate(-4deg); }
    78% { transform: translateX(10px) rotate(-4deg); }
    100% { transform: translateX(110%) rotate(-4deg); }
  }
  /* a limit hand: the strip arrives faster and stays longer */
  .t1 .strip,
  .t2 .strip {
    animation-name: sweepHold;
  }
  @keyframes sweepHold {
    0% { transform: translateX(-110%) rotate(-4deg); }
    16% { transform: translateX(0) rotate(-4deg); }
    84% { transform: translateX(10px) rotate(-4deg); }
    100% { transform: translateX(110%) rotate(-4deg); }
  }
  .t2 .strip {
    height: 170px;
  }
  /* room for the seal stamped over the kanji's corner */
  .t1 .strip,
  .t2 .strip {
    gap: 40px;
  }
  .kanji {
    font-family: var(--brush);
    font-size: 96px;
    line-height: 1;
    color: #17130f;
    letter-spacing: -4px;
    will-change: transform, opacity;
    animation: brush var(--d) ease-out both;
  }
  .t2 .kanji {
    font-size: 108px;
  }
  /* ink lands just after the paper: a quick scale-in, like a stroke hitting */
  @keyframes brush {
    0%, 12% { opacity: 0; transform: scale(1.35) translateX(-14px); }
    26% { opacity: 1; transform: scale(1) translateX(0); }
    100% { opacity: 1; transform: translateX(10px); }
  }
  .who {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    max-width: min(48vw, 440px);
    animation: brush var(--d) 60ms ease-out both;
  }
  .name {
    font-family: var(--serif);
    font-weight: 800;
    font-size: 26px;
    color: #17130f;
    max-width: 40vw;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .word i,
  .who2 i {
    /* the gap before "off": a margin, since a leading space in the markup is trimmed */
    margin-left: 0.6em;
    font-style: normal;
    letter-spacing: 2px;
    color: #17130f;
  }
  /* the hand's name: what the win was */
  .hname {
    margin-top: 3px;
    font-family: var(--serif);
    font-weight: 700;
    font-size: 15px;
    line-height: 1.2;
    color: #3d352a;
  }
  .word {
    font-size: 15px;
    font-weight: 800;
    letter-spacing: 4px;
    text-transform: uppercase;
    color: var(--shu);
  }
  .kanji {
    position: relative;
  }
  /* the limit's seal, stamped over the calligraphy's corner like a hanko */
  .lseal {
    position: absolute;
    right: -22px;
    bottom: -34px;
    display: inline-flex;
    letter-spacing: 0;
    filter: drop-shadow(0 6px 10px #0007);
  }

  /* ---------------------------------------------------------------- yakuman */
  .night {
    position: absolute;
    inset: 0;
    background: #07060a;
    opacity: 0;
    animation: night var(--d) ease both;
  }
  @keyframes night {
    10%, 88% { opacity: 0.86; }
  }
  /* a hanging scroll unrolls from the top */
  .scroll {
    position: relative;
    justify-self: center;
    width: min(88vw, 560px);
    padding: 26px 12px 22px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    background: #f3ead8;
    isolation: isolate;
    color: #17130f;
    border-top: 6px solid #17130f;
    border-bottom: 6px solid #17130f;
    box-shadow: 0 24px 60px #000c;
    transform-origin: top center;
    overflow: hidden;
    animation: unroll var(--d) cubic-bezier(0.6, 0, 0.2, 1) both;
  }
  .mine .scroll {
    border-color: var(--shu);
  }
  /* the washi's grain */
  .scroll::before {
    content: '';
    position: absolute;
    inset: 0;
    background-image: var(--grain);
    filter: invert(1);
    mix-blend-mode: multiply;
    opacity: 0.14;
    z-index: -1;
  }
  @keyframes unroll {
    0%, 6% { transform: scaleY(0.02); opacity: 0; }
    8% { opacity: 1; }
    24% { transform: scaleY(1); }
    90% { transform: scaleY(1); opacity: 1; }
    100% { transform: scaleY(1) translateY(-14px); opacity: 0; }
  }
  .mark {
    position: relative;
    display: grid;
    place-items: center;
    width: 210px;
    height: 190px;
  }
  .enso {
    position: absolute;
    inset: 0;
    margin: auto;
    width: 200px;
    height: 200px;
    opacity: 0;
    /* the circle in sumi ink */
    filter: brightness(0);
    animation: enso var(--d) ease-out both;
  }
  @keyframes enso {
    0%, 20% { opacity: 0; transform: rotate(-70deg) scale(0.8); }
    34% { opacity: 0.22; transform: rotate(-10deg) scale(1); }
    100% { opacity: 0.22; transform: rotate(-6deg) scale(1); }
  }
  .big {
    position: relative;
    font-family: var(--brush);
    font-size: 92px;
    line-height: 1;
    letter-spacing: -4px;
    color: #17130f;
    opacity: 0;
    animation: stroke var(--d) ease-out both;
  }
  /* the brush comes down hard: big and faint, then black and set */
  @keyframes stroke {
    0%, 24% { opacity: 0; transform: scale(1.9); }
    30% { opacity: 1; transform: scale(0.94); }
    33% { transform: scale(1); }
    100% { opacity: 1; transform: scale(1); }
  }
  .named {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 92px;
  }
  .kname {
    font-family: var(--brush);
    font-size: 38px;
    color: #9a7425;
    animation: rise var(--d) ease-out both;
    --at: 36%;
  }
  .ename {
    font-family: var(--serif);
    font-weight: 800;
    font-size: 22px;
    letter-spacing: 0.5px;
    animation: rise var(--d) ease-out both;
  }
  @keyframes rise {
    0%, 38% { opacity: 0; transform: translateY(8px); }
    46%, 100% { opacity: 1; transform: none; }
  }
  .who2 {
    display: flex;
    align-items: baseline;
    gap: 10px;
    animation: rise var(--d) 120ms ease-out both;
  }
  .who2 b {
    font-family: var(--serif);
    font-size: 22px;
    max-width: 50vw;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .who2 span {
    font-size: 14px;
    font-weight: 800;
    letter-spacing: 4px;
    text-transform: uppercase;
    color: var(--shu);
  }
  .hand {
    display: flex;
    flex-wrap: nowrap;
    justify-content: center;
    gap: 2px;
    margin-top: 4px;
  }
  .hand .t {
    display: inline-flex;
    opacity: 0;
    animation: lay 380ms ease-out both;
  }
  .hand .t.win {
    margin-left: 6px;
  }
  /* each tile set down on the paper */
  @keyframes lay {
    from { opacity: 0; transform: translateY(-14px) rotate(-6deg); }
    to { opacity: 1; transform: none; }
  }
  /* gold leaf, drifting down over the scroll */
  .leaf {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }
  .leaf i {
    position: absolute;
    top: -12px;
    width: var(--s);
    height: calc(var(--s) * 0.8);
    background: #c9a24a;
    opacity: 0;
    transform: rotate(var(--r));
    animation: leaf 2400ms ease-in both;
  }
  @keyframes leaf {
    0% { opacity: 0; transform: translate(0, 0) rotate(var(--r)); }
    12% { opacity: 0.9; }
    85% { opacity: 0.8; }
    100% { opacity: 0; transform: translate(var(--dx), 440px) rotate(calc(var(--r) + 220deg)); }
  }
  /* big screens (and streams scaled down to 720p): everything larger */
  @media (min-width: 1000px) and (min-height: 640px) {
    .strip { height: 220px; gap: 28px; }
    .t1 .strip, .t2 .strip { height: 240px; gap: 64px; }
    .kanji { font-size: 150px; }
    .t2 .kanji { font-size: 164px; }
    .name { font-size: 40px; }
    .word { font-size: 22px; }
    .hname { font-size: 24px; }
    .lseal { transform: scale(1.4); transform-origin: top left; }
    .scroll { width: min(70vw, 680px); padding: 34px 20px 28px; gap: 14px; }
    .mark { width: 280px; height: 250px; }
    .enso { width: 270px; height: 270px; }
    .big { font-size: 128px; }
    .ename { font-size: 30px; }
    .kname { font-size: 50px; }
    .who2 b { font-size: 30px; }
    .who2 span { font-size: 18px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .strip, .kanji, .who, .scroll, .enso, .big, .kname, .ename, .who2, .hand .t, .leaf i { animation: none; opacity: 1; }
    .leaf { display: none; }
  }
</style>
