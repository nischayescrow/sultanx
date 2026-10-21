// Keeps the admin's copy of DriftGame's remote-config key schemas identical
// to DriftGame. The admin writes the same `config_entries` documents, so it
// must validate with exactly the same zod schemas.
//
//   npm run config:check-sync   fails if any copy differs from DriftGame
//   npm run config:sync         copies the files again
//
// DriftGame is read from ../../DriftGame/backend/src (override with
// DRIFTGAME_SRC). Only import paths are rewritten; nothing else changes.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const adminSrc = resolve(here, '..', 'src');
const driftSrc = resolve(
  process.env.DRIFTGAME_SRC ?? join(here, '..', '..', '..', 'DriftGame', 'backend', 'src'),
);
const outDir = join(adminSrc, 'modules', 'game-config', 'driftgame');

const KEYS = [
  'ab',
  'club',
  'daily-reward',
  'flags',
  'lobby',
  'maintenance',
  'prosperity',
  'rank',
  'scoring',
  'season-calendar',
  'version-policy',
];

const FILES = [
  ...KEYS.map((k) => `modules/config/keys/${k}.schema.ts`),
  'modules/config/keys/registry.ts',
  'modules/scoring/scoring.types.ts',
  'modules/scoring/constants.v1.ts',
  'modules/clock/clock.util.ts',
  'modules/gamemode/types/game-mode-code.ts',
  'modules/inbox/types/inbox.types.ts',
  'modules/inbox/schemas/inbox-message.schema.ts',
];

/** DriftGame path → admin copy path (under driftgame/). */
const target = (file) =>
  join(outDir, file.replace(/^modules\/config\//, 'config/').replace(/^modules\//, ''));

const IMPORTS = [
  ["'@/modules/assetData/schemas/assetData.schema'", "'@/modules/asset-data/schemas/assetData.schema'"],
  ["'@/modules/scoring/scoring.types'", "'../../scoring/scoring.types'"],
  ["'@/modules/scoring/constants.v1'", "'../../scoring/constants.v1'"],
];

const HEADER =
  '// Copied from DriftGame backend/src/%s by `npm run config:sync`. Do not edit here.\n' +
  '/* eslint-disable */\n';

const normalize = (text) => text.replace(/\r\n/g, '\n');

function render(file) {
  let text = normalize(readFileSync(join(driftSrc, file), 'utf8'));
  for (const [from, to] of IMPORTS) text = text.split(from).join(to);
  return HEADER.replace('%s', file) + text;
}

/** Both apps must agree on the AssetType values the daily_reward schema uses. */
function assetTypeBlock(path) {
  const text = normalize(readFileSync(path, 'utf8'));
  const match = text.match(/export enum AssetType \{[\s\S]*?\n\}/);
  return match ? match[0].replace(/\s*\/\/.*$/gm, '').replace(/\s+/g, ' ') : null;
}

if (!existsSync(driftSrc)) {
  console.error(`DriftGame source not found at ${driftSrc} (set DRIFTGAME_SRC).`);
  process.exit(2);
}

const write = process.argv.includes('--write');
const problems = [];

for (const file of FILES) {
  const out = target(file);
  const want = render(file);
  if (write) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, want);
  } else if (!existsSync(out)) {
    problems.push(`missing copy: ${file}`);
  } else if (normalize(readFileSync(out, 'utf8')) !== want) {
    problems.push(`differs from DriftGame: ${file}`);
  }
}

const driftEnum = assetTypeBlock(join(driftSrc, 'modules/assetData/schemas/assetData.schema.ts'));
const adminEnum = assetTypeBlock(join(adminSrc, 'modules/asset-data/schemas/assetData.schema.ts'));
if (!driftEnum || driftEnum !== adminEnum) {
  problems.push('AssetType enum differs between DriftGame and the admin');
}

if (write) {
  let commit = 'unknown';
  try {
    commit = execFileSync('git', ['-C', driftSrc, 'rev-parse', '--short', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
  } catch {
    // Not a git checkout; keep "unknown".
  }
  writeFileSync(
    join(outDir, 'SOURCE.md'),
    `# DriftGame config schemas\n\nCopied from DriftGame commit \`${commit}\` by \`npm run config:sync\`.\n` +
      'Files here are generated. Change them in DriftGame, then run the sync again.\n',
  );
  console.log(`Copied ${FILES.length} files from DriftGame ${commit}.`);
}

if (problems.length) {
  console.error(problems.map((p) => `- ${p}`).join('\n'));
  if (!write) console.error('Run `npm run config:sync` after checking the DriftGame change.');
  process.exit(1);
}
if (!write) console.log(`All ${FILES.length} DriftGame config files match.`);
