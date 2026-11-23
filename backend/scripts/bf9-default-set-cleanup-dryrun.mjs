// BF9 §39 default-set cleanup dry run: read only, prints what `migrate:up` would change.
// Run (inside backend/): node --env-file=.env scripts/bf9-default-set-cleanup-dryrun.mjs [--accounts]
//   --accounts  also print the per-account split (default / bought / earned …)
import { createRequire } from 'node:module';
import { MongoClient } from 'mongodb';

const require = createRequire(import.meta.url);
const FILE = '20261123100000-bf9DefaultSetCleanup.js';
const migration = require(`../migrations/${FILE}`);

const client = new MongoClient(process.env.MONGODB_URI);
try {
  await client.connect();
  const db = client.db();
  const applied = await db
    .collection('migration_changelog')
    .findOne({ fileName: FILE });
  const p = await migration.plan(db);
  console.log(`db: ${db.databaseName}; bf9DefaultSetCleanup applied: ${Boolean(applied)}`);
  console.log(JSON.stringify(p.counts, null, 1));
  console.log('sample:', JSON.stringify(p.sample, null, 1));
  if (process.argv.includes('--accounts')) {
    console.log(
      'per account (userId starter default bought earned timed keptUnknown carConfigs | removed per category | starter added):',
    );
    for (const a of p.perAccount)
      console.log(
        [a.userId, a.starter, a.default, a.bought, a.earned, a.timed, a.keptUnknown, a.carConfigs].join(' '),
        '|',
        Object.entries(a.removedPerCategory)
          .map(([f, n]) => `${f.replace(/^own/, '')}:${n}`)
          .join(' '),
        '|',
        a.starterAdded.join(',') || '-',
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
