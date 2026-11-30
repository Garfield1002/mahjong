<script lang="ts"></script>

<!-- Shared SVG filters for the ink & paper look. Rendered once; referenced by
     CSS `filter: url(#…)` and by SVG elements anywhere in the app. -->
<svg class="defs" aria-hidden="true" width="0" height="0">
  <!-- a hand-cut edge: a seal's carved border, a torn paper strip -->
  <filter id="ink-rough" x="-5%" y="-5%" width="110%" height="110%">
    <feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="2" seed="3" />
    <feDisplacementMap in="SourceGraphic" scale="4" xChannelSelector="R" yChannelSelector="G" />
  </filter>
  <!-- torn paper: coarser, more ragged -->
  <filter id="ink-torn" x="-5%" y="-20%" width="110%" height="140%">
    <feTurbulence type="fractalNoise" baseFrequency="0.035 0.12" numOctaves="3" seed="9" />
    <feDisplacementMap in="SourceGraphic" scale="9" xChannelSelector="R" yChannelSelector="G" />
  </filter>
  <!-- dry brush: streaks along the stroke + ragged edges -->
  <filter id="ink-brush" x="-5%" y="-30%" width="110%" height="160%">
    <feTurbulence type="fractalNoise" baseFrequency="0.004 0.22" numOctaves="2" seed="7" result="streak" />
    <feColorMatrix in="streak" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.4 1.55" result="mask" />
    <feComposite in="SourceGraphic" in2="mask" operator="in" result="streaked" />
    <feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves="2" seed="2" result="edge" />
    <feDisplacementMap in="streaked" in2="edge" scale="7" xChannelSelector="R" yChannelSelector="G" />
  </filter>
</svg>

<style>
  .defs {
    position: absolute;
    width: 0;
    height: 0;
    overflow: hidden;
  }
</style>
