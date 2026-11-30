// BF30 dev grant rewrite dry run (Maulik §91.4): read only, counts only.
// Prints the S1 placeholder grants `up` would move to their final ids (per
// placeholder id), the players they belong to, grants already rewritten (by
// row / item status) and how many final ids are still missing from the
// catalog seed (`up` refuses while any are missing and there is work).
// Run (inside backend/): node --env-file=.env scripts/bf30-s1-grant-rewrite-dryrun.mjs
import { createRequire } from 'node:module';
import { MongoClient } from 'mongodb';

const require = createRequire(import.meta.url);
const FILE = '20261128120100-bf30S1GrantRewrite.js';
const migration = require(`../migrations/${FILE}`);

const client = new MongoClient(process.env.MONGODB_URI);
try {
  await client.connect();
  const db = client.db();
  const applied = await db
    .collection('migration_changelog')
    .findOne({ fileName: FILE });
  const configApplied = await db
    .collection('migration_changelog')
    .findOne({ fileName: '20261128120000-bf30S1FinalIds.js' });
  const p = await migration.plan(db);
  console.log(
    `db: ${db.databaseName}; bf30S1FinalIds applied: ${Boolean(configApplied)}; bf30S1GrantRewrite applied: ${Boolean(applied)}`,
  );
  console.log(`grants to rewrite: ${p.toRewrite} (players: ${p.players})`);
  for (const code of Object.keys(p.byCode).sort()) {
    console.log(`  ${code} → ${migration.FINAL_IDS[code]}: ${p.byCode[code]}`);
  }
  console.log(`already rewritten: ${p.rewritten}`);
  for (const [k, n] of Object.entries(p.rewrittenByStatus)) {
    console.log(`  row/item ${k}: ${n}`);
  }
  console.log(
    `final ids missing from the catalog seed: ${p.missingFinalIds.length} of 49`,
  );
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
