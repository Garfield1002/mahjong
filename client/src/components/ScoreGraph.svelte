<script lang="ts">
  /** A game's scores, hand by hand. Tap a name's place in the standings to follow that player. */
  import Lines from './Lines.svelte';
  import { windKanji, windName } from '../lib/tiles';

  export let names: string[];
  /** the scores at the start, then after each hand */
  export let scores: number[][];
  /** each hand's round */
  export let rounds: { wind: number; kyoku: number; honba: number }[];
  export let focus: number;

  const E = ['E', 'S', 'W', 'N'];
  $: lines = names.map((name, s) => ({ key: String(s), name, values: scores.map((r) => r[s] ?? 0) }));
  $: labels = ['Start', ...rounds.map((r) => `${windName(r.wind)} ${r.kyoku}${r.honba ? ` · ${r.honba} honba` : ''}`)];
  // the first hand of each wind; close ones would touch
  $: ticks = rounds
    .map((r, i) => ({ at: i + 1, text: `${E[r.wind - 27] ?? windKanji(r.wind)}${r.kyoku}`, r }))
    .filter((t, i) => i === 0 || rounds[i - 1]!.wind !== t.r.wind || (rounds.length < 7 && rounds[i - 1]!.kyoku !== t.r.kyoku));
</script>

<Lines {lines} {labels} {ticks} focus={String(focus)} base={scores[0]?.[0] ?? null} axis={(n) => (n === 0 ? '0' : `${n / 1000}k`)} height={170} title="Scores, hand by hand" />
