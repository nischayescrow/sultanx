// M20 old auction indexes dry run: read only, prints what `migrate:up` would drop.
// Run (inside backend/): node --env-file=.env scripts/m20-old-auction-indexes-dryrun.mjs
import { createRequire } from 'node:module';
import { MongoClient } from 'mongodb';

const require = createRequire(import.meta.url);
const FILE = '20261120120000-m20DropOldAuctionIndexes.js';
const migration = require(`../migrations/${FILE}`);

const client = new MongoClient(process.env.MONGODB_URI);
try {
  await client.connect();
  const db = client.db();
  const applied = await db
    .collection('migration_changelog')
    .findOne({ fileName: FILE });
  const { drop } = await migration.plan(db);
  console.log(
    `db: ${db.databaseName}; m20DropOldAuctionIndexes applied: ${Boolean(applied)}`,
  );
  console.log(`would drop: ${drop.length ? drop.join(', ') : 'none'}`);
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
