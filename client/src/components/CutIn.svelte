<script lang="ts">
  import { cutin } from '../lib/fx';
</script>

{#if $cutin}
  {#key $cutin.id}
    <div class="cutin" class:mine={$cutin.you} aria-live="polite">
      <div class="strip">
        <span class="paper"></span>
        <span class="kanji">立直</span>
        <span class="who">
          <span class="name">{$cutin.name}</span>
          <span class="word">riichi</span>
        </span>
      </div>
    </div>
  {/key}
{/if}

<style>
  .cutin {
    position: fixed;
    inset: 0;
    z-index: 60;
    pointer-events: none;
    display: grid;
    align-content: center;
    /* the table dims while the strip passes */
    animation: dim 1.7s ease both;
  }
  @keyframes dim {
    0%, 100% { background: transparent; }
    18%, 75% { background: #0000007a; }
  }
  /* a torn strip of washi swept across the table */
  .strip {
    position: relative;
    margin-top: -12vh;
    height: 132px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 18px;
    transform: rotate(-4deg);
    animation: sweep 1.7s cubic-bezier(0.7, 0, 0.2, 1) both;
  }
  .paper {
    position: absolute;
    inset: 0 -40px;
    background:
      linear-gradient(180deg, #00000010, transparent 30%, transparent 70%, #00000018),
      #f2e8d4;
    filter: url(#ink-torn) drop-shadow(0 14px 22px #000a);
  }
  .paper::after {
    content: '';
    position: absolute;
    inset: 0;
    background-image: var(--grain);
    filter: invert(1);
    mix-blend-mode: multiply;
    opacity: 0.5;
  }
  .mine .paper {
    background:
      linear-gradient(180deg, #00000010, transparent 30%, transparent 70%, #00000018),
      #f4dccb;
  }
  @keyframes sweep {
    0% { clip-path: inset(0 100% 0 0); transform: rotate(-4deg) translateX(-30px); }
    22% { clip-path: inset(0 0 0 0); transform: rotate(-4deg) translateX(0); }
    78% { clip-path: inset(0 0 0 0); transform: rotate(-4deg) translateX(8px); }
    100% { clip-path: inset(0 0 0 100%); transform: rotate(-4deg) translateX(40px); }
  }
  .kanji {
    position: relative;
    font-family: var(--brush);
    font-size: 96px;
    line-height: 1;
    color: #17130f;
    letter-spacing: -4px;
    filter: url(#ink-rough);
    animation: brush 1.7s ease-out both;
  }
  /* ink lands just after the paper: a quick scale-in, like a stroke hitting */
  @keyframes brush {
    0%, 12% { opacity: 0; transform: scale(1.35) translateX(-14px); }
    26% { opacity: 1; transform: scale(1) translateX(0); }
    100% { opacity: 1; transform: translateX(10px); }
  }
  .who {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;
    animation: brush 1.7s ease-out both;
    animation-delay: 60ms;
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
  .word {
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 4px;
    text-transform: uppercase;
    color: var(--shu);
  }
  @media (prefers-reduced-motion: reduce) {
    .strip, .kanji, .who { animation: none; }
  }
</style>
