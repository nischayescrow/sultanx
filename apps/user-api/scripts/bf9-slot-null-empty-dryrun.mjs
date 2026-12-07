// BF9 per-car slot "empty = null" dry run: read only, prints what `migrate:up` would change.
// Run (inside backend/): node --env-file=.env scripts/bf9-slot-null-empty-dryrun.mjs
import { createRequire } from 'node:module';
import { MongoClient } from 'mongodb';

const require = createRequire(import.meta.url);
const FILE = '20261121090000-bf9SlotNullEmpty.js';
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
    `db: ${db.databaseName}; bf9SlotNullEmpty applied: ${Boolean(applied)}`,
  );
  console.log(JSON.stringify(p.counts, null, 1));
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
