import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

function extractFromContent(content) {
  const baseMatch = content.match(/@Controller\('([^']+)'\)/);
  if (!baseMatch) return [];
  const base = baseMatch[1];
  const routes = [];
  for (const line of content.split('\n')) {
    if (/^\s*\/\//.test(line.trim())) continue;
    const m = line.match(/^\s*@(Get|Post|Patch|Delete|Put)\('([^']+)'/);
    if (m) routes.push(`${m[1].toUpperCase()} /${base}/${m[2]}`);
  }
  return routes;
}

function walkFeature(rootDir) {
  const out = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.controller.ts')) {
        out.push(...extractFromContent(fs.readFileSync(full, 'utf8')));
      }
    }
  }
  walk(rootDir);
  return out.sort();
}

function walkMain(repoRoot) {
  const list = execSync('git ls-tree -r --name-only main -- backend/src/modules', {
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((f) => f.endsWith('.controller.ts'));

  const out = [];
  for (const file of list) {
    const content = execSync(`git show main:${file}`, {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    out.push(...extractFromContent(content));
  }
  return out.sort();
}

const repoRoot = path.resolve(process.cwd(), '..');
const featureRoutes = walkFeature(path.join(repoRoot, 'backend', 'src', 'modules'));
const mainRoutes = walkMain(repoRoot);

const outDir = path.join(repoRoot, 'backend', 'scripts', 'seed-output');
fs.writeFileSync(path.join(outDir, 'feature-branch-active-routes.txt'), featureRoutes.join('\n'));
fs.writeFileSync(path.join(outDir, 'main-branch-active-routes.txt'), mainRoutes.join('\n'));

const mainSet = new Set(mainRoutes);
const featureSet = new Set(featureRoutes);
const removed = mainRoutes.filter((r) => !featureSet.has(r));
const added = featureRoutes.filter((r) => !mainSet.has(r));

fs.writeFileSync(
  path.join(outDir, 'route-diff-main-to-feature.txt'),
  [
    `# Route diff main -> feature/otherUserProfile`,
    `main count: ${mainRoutes.length}`,
    `feature count: ${featureRoutes.length}`,
    '',
    '## Removed on feature',
    ...removed.map((r) => `- ${r}`),
    '',
    '## Added/changed on feature',
    ...added.map((r) => `- ${r}`),
  ].join('\n'),
);

console.log(JSON.stringify({ main: mainRoutes.length, feature: featureRoutes.length, removed: removed.length, added: added.length }));
