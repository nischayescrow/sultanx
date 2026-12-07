// M20 plate lease cleanup dry run: read only, prints what `migrate:up` would do.
// Run (inside backend/): node --env-file=.env scripts/m20-plate-lease-dryrun.mjs
import { createRequire } from 'node:module';
import { MongoClient } from 'mongodb';

const require = createRequire(import.meta.url);
const FILE = '20261119180000-m20PlateLeaseCleanup.js';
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
    `db: ${db.databaseName}; m20PlateLeaseCleanup applied: ${Boolean(applied)}`,
  );
  console.log(JSON.stringify(p.counts, null, 1));
  if (p.blocked)
    console.log('BLOCKED: old-model auctions still hold RG; up would stop.');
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
