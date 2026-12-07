// M21 Rename Card stack fill dry run (Maulik §40): read only. Prints the
// account count, the distribution of stack values the fill would set, every
// account that would go below 0 (reported, never clamped), the audit rows it
// would write, accounts already done and orphan inventories.
// Run (inside backend/): node --env-file=.env scripts/m21-rename-card-stack-dryrun.mjs
import { createRequire } from 'node:module';
import { MongoClient } from 'mongodb';

const require = createRequire(import.meta.url);
const FILE = '20261121120000-m21RenameCardStack.js';
const migration = require(`../migrations/${FILE}`);

const client = new MongoClient(process.env.MONGODB_URI);
try {
  await client.connect();
  const db = client.db();
  const applied = await db
    .collection('migration_changelog')
    .findOne({ fileName: FILE });
  const p = await migration.plan(db);
  console.log(
    `db: ${db.databaseName}; m21RenameCardStack applied: ${Boolean(applied)}`,
  );
  console.log(
    `inventories: ${p.inventories}; accounts: ${p.accounts} (to fill: ${p.todo.length}, already done: ${p.done.length}); orphan inventories (no user, skipped): ${p.orphans.length}`,
  );
  const dist = Object.keys(p.distribution)
    .map(Number)
    .sort((a, b) => a - b)
    .map((v) => `${v}: ${p.distribution[v]}`)
    .join(', ');
  console.log(`stack after fill (value: accounts): ${dist || 'none'}`);
  console.log(
    `audit rows to write: starter ${p.rowsByKind.starter}, reward grants ${p.rowsByKind.reward}, renames ${p.rowsByKind.rename}, migration_fill ${p.rowsByKind.migration_fill}`,
  );
  console.log(`accounts below 0 (up refuses while any): ${p.negatives.length}`);
  for (const n of p.negatives.slice(0, 100)) {
    console.log(
      `  ${n.playerId ?? n.userId}: ${n.target} (1 starter + ${n.parts.grants} grants + ${n.sum} existing rows − ${n.parts.cardRenames} card renames)`,
    );
  }
  const preset = p.todo.filter((t) => t.stack !== null);
  console.log(
    `to fill with a stack already set (post-deploy writes): ${preset.length}`,
  );
  console.log(`already done with stack ≠ Σ rows: ${p.doneMismatch.length}`);
  for (const d of p.doneMismatch.slice(0, 50)) {
    console.log(
      `  ${d.playerId ?? d.userId}: stack ${d.stack} vs rows ${d.sum}`,
    );
  }
} catch (error) {
  // Never print the connection string.
  console.log(
    'dry run failed:',
    error?.name,
    String(error?.message ?? '').replace(/mongodb(\+srv)?:\/\/\S+/g, '<uri>'),
  );
  process.exitCode = 1;
} finally {
  await client.close();
}
