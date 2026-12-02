<script lang="ts">
  import { cutin } from '../lib/fx';
  // fetch the paper now: a first riichi mustn't sweep across bare, waiting for it
  if (typeof Image !== 'undefined') for (const f of ['torn.svg', 'torn-mine.svg']) new Image().src = `/art/${f}`;
</script>

{#if $cutin}
  {#key $cutin.id}
    <div class="cutin" class:mine={$cutin.you} aria-live="polite">
      <div class="dim"></div>
      <div class="strip">
        <span class="kanji">{$cutin.kind === 'riichi' ? '立直' : '和了'}</span>
        <span class="who">
          <span class="name">{$cutin.name}</span>
          <span class="word">{$cutin.kind}{#if $cutin.from}<i> off {$cutin.from}</i>{/if}</span>
        </span>
      </div>
    </div>
  {/key}
{/if}

<!-- Performance: everything here animates only transform/opacity (GPU), and the
     torn washi is a pre-baked image (art/torn.svg). Live SVG filters on moving
     elements stalled phones on the first frame. -->
<style>
  .cutin {
    position: fixed;
    inset: 0;
    z-index: 60;
    pointer-events: none;
    display: grid;
    align-content: center;
    overflow: hidden;
  }
  /* the table dims while the strip passes */
  .dim {
    position: absolute;
    inset: 0;
    background: #000;
    opacity: 0;
    animation: dim 1.7s ease both;
  }
  @keyframes dim {
    18%, 75% { opacity: 0.48; }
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
    animation: sweep 1.7s cubic-bezier(0.7, 0, 0.2, 1) both;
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
  .kanji {
    font-family: var(--brush);
    font-size: 96px;
    line-height: 1;
    color: #17130f;
    letter-spacing: -4px;
    will-change: transform, opacity;
    animation: brush 1.7s ease-out both;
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
    animation: brush 1.7s 60ms ease-out both;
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
  .word i {
    font-style: normal;
    letter-spacing: 2px;
    color: #17130f;
  }
  .word {
    font-size: 15px;
    font-weight: 800;
    letter-spacing: 4px;
    text-transform: uppercase;
    color: var(--shu);
  }
  @media (prefers-reduced-motion: reduce) {
    .strip, .kanji, .who { animation: none; }
  }
</style>
