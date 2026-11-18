// M13 no-case bans migration dry run: read only, prints what `migrate:up` would do.
// Run (inside backend/): node --env-file=.env scripts/m13-no-case-bans-dryrun.mjs
import { createRequire } from 'node:module';
import { MongoClient } from 'mongodb';

const require = createRequire(import.meta.url);
const migration = require('../migrations/20261118120000-m13NoCaseBans.js');

const client = new MongoClient(process.env.MONGODB_URI);
try {
  await client.connect();
  const db = client.db();
  const applied = await db
    .collection('migration_changelog')
    .findOne({ fileName: '20261118120000-m13NoCaseBans.js' });
  const p = await migration.plan(db);
  console.log(
    `db: ${db.databaseName}; m13NoCaseBans applied: ${Boolean(applied)}`,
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
