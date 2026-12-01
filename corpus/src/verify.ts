/**
 * Corpus verification CLI.
 *
 *   npm run corpus                      # runs against the bundled fixtures
 *   npm run corpus -- path/to/logs      # a .mjai.jsonl file or a directory of them
 *   npm run corpus -- logs --max 20     # show up to 20 mismatch details
 *   npm run corpus -- logs --engine     # also replay each game through the engine
 *        [--aka N] [--tonpuu|--hanchan] # rules (default: inferred from each log)
 *
 * Real Houou-room logs in mjai form: https://huggingface.co/datasets/nikketryhard/tenhou-houou-mjai
 * (one tar per year of zstd-compressed .mjai.json files). They are third-party
 * records from Tenhou.net: download them yourself; nothing from them is
 * committed or redistributed here.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGames } from './mjai.js';
import { replayGame, type HoraCheck } from './replay.js';
import { replayThroughEngine, inferRules } from './engine-replay.js';
import type { RuleConfig } from '@mahjong/engine';

function collectFiles(path: string): string[] {
  const s = statSync(path);
  if (s.isFile()) return [path];
  const out: string[] = [];
  for (const name of readdirSync(path)) {
    if (name.endsWith('.jsonl') || name.endsWith('.mjai') || name.endsWith('.mjai.json')) out.push(join(path, name));
  }
  return out.sort();
}

function main(): void {
  const args = process.argv.slice(2);
  let maxDetails = 10;
  const mi = args.indexOf('--max');
  if (mi >= 0) {
    maxDetails = Number(args[mi + 1] ?? 10);
    args.splice(mi, 2);
  }
  // --engine: also replay every game move by move through the game engine
  const ei = args.indexOf('--engine');
  const throughEngine = ei >= 0;
  if (throughEngine) args.splice(ei, 1);
  const flag = (name: string) => {
    const i = args.indexOf(name);
    if (i < 0) return false;
    args.splice(i, 1);
    return true;
  };
  const overrides: Partial<RuleConfig> = {};
  const ai = args.indexOf('--aka');
  if (ai >= 0) {
    overrides.aka = Number(args[ai + 1]);
    args.splice(ai, 2);
  }
  if (flag('--tonpuu')) overrides.length = 'tonpuusen';
  if (flag('--hanchan')) overrides.length = 'hanchan';
  let engHands = 0;
  let endsChecked = 0;
  let endsSame = 0;
  let engOk = 0;
  const engBad: string[] = [];
  const here = dirname(fileURLToPath(import.meta.url));
  const target = args[0] ?? join(here, '..', 'fixtures');

  const files = collectFiles(target);
  if (files.length === 0) {
    console.error(`no .jsonl/.mjai files found at ${target}`);
    process.exit(1);
  }

  let games = 0;
  let replayErrors = 0;
  let horas = 0;
  let fuHanChecked = 0;
  let fuHanMatch = 0;
  let pointsChecked = 0;
  let pointsMatch = 0;
  let noYaku = 0;
  const mismatches: HoraCheck[] = [];

  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const game of parseGames(text)) {
      games++;
      let checks: HoraCheck[] = [];
      try {
        checks = replayGame(game);
      } catch (e) {
        replayErrors++;
        if (replayErrors <= maxDetails) console.error(`replay error in ${file}: ${(e as Error).message}`);
      }
      if (throughEngine) {
        try {
          const evs = game as unknown as Parameters<typeof replayThroughEngine>[0];
          for (const h of replayThroughEngine(evs, { ...inferRules(evs), ...overrides })) {
            engHands++;
            if (h.matchEnds !== undefined) { endsChecked++; if (h.matchEnds) endsSame++; }
            if (h.ok) engOk++;
            else if (engBad.length < maxDetails) engBad.push(`${file} ${h.label}: ${h.notes.join('; ')}`);
          }
        } catch (e) {
          engBad.push(`${file}: ${(e as Error).message}`);
        }
      }
      for (const c of checks) {
        horas++;
        if (!c.engine.agari) noYaku++;
        if (c.fuHanChecked) {
          fuHanChecked++;
          if (c.fuHanMatch) fuHanMatch++;
          else mismatches.push(c);
        }
        if (c.pointsChecked) {
          pointsChecked++;
          if (c.pointsMatch) pointsMatch++;
          else if (!c.fuHanChecked) mismatches.push(c);
        }
      }
    }
  }

  const pct = (a: number, b: number) => (b === 0 ? 'n/a' : `${((100 * a) / b).toFixed(2)}%`);

  console.log('\n=== Corpus verification ===');
  console.log(`files:            ${files.length}`);
  console.log(`games:            ${games}`);
  console.log(`horas (wins):     ${horas}`);
  console.log(`fu/han checked:   ${fuHanChecked}   agree: ${fuHanMatch} (${pct(fuHanMatch, fuHanChecked)})`);
  console.log(`points checked:   ${pointsChecked}   agree: ${pointsMatch} (${pct(pointsMatch, pointsChecked)})`);
  if (throughEngine) {
    console.log(`engine replay:    ${engHands} hands, ${engOk} identical (${pct(engOk, engHands)})`);
    console.log(`match ends:       ${endsChecked} games, ${endsSame} end where the log does (${pct(endsSame, endsChecked)})`);
    for (const b of engBad) console.log(`   ✗ ${b}`);
  }
  if (noYaku > 0) console.log(`engine found NO yaku on ${noYaku} logged win(s) — scorer gaps`);

  if (mismatches.length) {
    console.log(`\n--- first ${Math.min(maxDetails, mismatches.length)} mismatch(es) ---`);
    for (const m of mismatches.slice(0, maxDetails)) {
      console.log(
        `  [${m.kyoku}] winner ${m.winner} ${m.winType}: ` +
          `engine ${m.engine.han}han/${m.engine.fu}fu/${m.engine.points}pts ` +
          `[${m.engine.yaku.map((y) => `${y.name}:${y.han}`).join(', ') || 'no yaku'}]`,
      );
      for (const n of m.notes) console.log(`      ${n}`);
    }
  }

  if (replayErrors) console.log(`scorer replay errors: ${replayErrors} game(s)`);
  const ok =
    replayErrors === 0 &&
    horas + engHands > 0 && // nothing checked is not "all agree"
    (fuHanChecked === 0 || fuHanMatch === fuHanChecked) &&
    (pointsChecked === 0 || pointsMatch === pointsChecked) &&
    (!throughEngine || (engOk === engHands && engBad.length === 0));
  console.log(ok ? '\nAll checked hands agree ✅' : '\nMismatches found ❌');
  process.exit(ok ? 0 : 1);
}

main();
