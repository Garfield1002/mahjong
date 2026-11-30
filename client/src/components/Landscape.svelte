<script lang="ts"></script>

<!-- A sumi-e horizon behind the lobby: ridges washed in ink, mist between them,
     and a vermilion sun low in the sky. Pure SVG, scales with the screen. -->
<div class="land" aria-hidden="true">
  <svg viewBox="0 0 400 260" preserveAspectRatio="xMidYMax slice">
    <defs>
      <linearGradient id="ridge-fade" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="currentColor" stop-opacity="1" />
        <stop offset="1" stop-color="currentColor" stop-opacity="0" />
      </linearGradient>
      <filter id="wash" x="-10%" y="-10%" width="120%" height="120%">
        <feTurbulence type="fractalNoise" baseFrequency="0.02 0.05" numOctaves="3" seed="11" />
        <feDisplacementMap in="SourceGraphic" scale="10" xChannelSelector="R" yChannelSelector="G" />
        <feGaussianBlur stdDeviation="0.6" />
      </filter>
    </defs>
    <circle class="sun" cx="262" cy="122" r="19" />
    <g filter="url(#wash)">
      <path class="r1" d="M0 150 L30 128 L52 138 L84 104 L108 122 L136 96 L170 132 L196 120 L230 146 L262 118 L300 140 L330 112 L364 134 L400 120 L400 260 L0 260 Z" />
      <path class="r2" d="M0 182 L40 160 L72 172 L110 140 L146 168 L182 150 L222 178 L256 156 L290 172 L326 146 L364 168 L400 156 L400 260 L0 260 Z" />
      <path class="r3" d="M0 214 L36 196 L80 206 L120 186 L168 208 L214 194 L252 212 L300 192 L344 210 L400 198 L400 260 L0 260 Z" />
    </g>
  </svg>
</div>

<style>
  .land {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    height: min(46vh, 420px);
    pointer-events: none;
    color: var(--text);
    z-index: 0;
  }
  svg {
    width: 100%;
    height: 100%;
    display: block;
  }
  .sun {
    fill: var(--shu);
    opacity: 0.55;
  }
  path {
    fill: url(#ridge-fade);
  }
  .r1 { opacity: 0.06; }
  .r2 { opacity: 0.09; }
  .r3 { opacity: 0.14; }
  @media (prefers-color-scheme: light) {
    .land { color: #2a241c; }
    .r1 { opacity: 0.1; }
    .r2 { opacity: 0.15; }
    .r3 { opacity: 0.22; }
    .sun { opacity: 0.7; }
  }
</style>
