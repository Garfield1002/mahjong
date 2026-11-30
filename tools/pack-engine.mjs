// Build the engine as a standalone, publishable npm package in engine/dist:
// compiled ESM + type declarations + README/LICENSE, zero dependencies.
//   node tools/pack-engine.mjs            -> engine/dist (then: cd engine/dist && npm publish)
// The workspace keeps importing the TypeScript sources directly.
import { execSync } from 'node:child_process';
import { rmSync, writeFileSync, copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const dist = join(root, 'engine/dist');
rmSync(dist, { recursive: true, force: true });
execSync('npx tsc -p engine/tsconfig.build.json', { cwd: root, stdio: 'inherit' });
const name = process.env.PKG_NAME ?? 'riichi-mahjong-engine';
const version = process.env.PKG_VERSION ?? '0.1.0';
writeFileSync(
  join(dist, 'package.json'),
  JSON.stringify(
    {
      name,
      version,
      description: 'Riichi mahjong engine (Tenhou rules): legal moves, scoring, shanten, a bot, replay, mjai export',
      license: 'MIT',
      type: 'module',
      main: './index.js',
      types: './index.d.ts',
      exports: { '.': { types: './index.d.ts', import: './index.js' } },
      sideEffects: false,
      keywords: ['riichi', 'mahjong', 'tenhou', 'mjai', 'shanten', 'scoring'],
    },
    null,
    2,
  ) + '\n',
);
copyFileSync(join(root, 'LICENSE'), join(dist, 'LICENSE'));
writeFileSync(
  join(dist, 'README.md'),
  readFileSync(join(root, 'README.md'), 'utf8').replace(/^# Riichi/, `# ${name}\n\nThe game engine of Riichi, published on its own. Project README below.\n\n# Riichi`),
);
console.log(`built ${name}@${version} in engine/dist`);
