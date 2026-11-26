// BF15 member-accessory migration dry run: read only, prints what `migrate:up` would do.
// Run (inside backend/): node --env-file=.env scripts/bf15-member-accessory-dryrun.mjs
import { createRequire } from 'node:module';
import { MongoClient } from 'mongodb';

const require = createRequire(import.meta.url);
const migration = require('../migrations/20261126100000-bf15MemberAccessory.js');

const client = new MongoClient(process.env.MONGODB_URI);
try {
  await client.connect();
  const db = client.db();
  const applied = await db
    .collection('migration_changelog')
    .findOne({ fileName: '20261126100000-bf15MemberAccessory.js' });
  const p = await migration.plan(db);
  console.log(
    `db: ${db.databaseName}; bf15MemberAccessory applied: ${Boolean(applied)}`,
  );
  console.log(JSON.stringify(p.counts, null, 1));
  console.log(
    'insert:',
    p.steps.insert
      .map(({ item }) => `${item.code}=${item.type}:${item.assetId}`)
      .join(' ') || 'none',
  );
  if (p.steps.clash.length)
    console.log('CLASHES:\n- ' + p.steps.clash.join('\n- '));
  const subs = await db.collection('subscriptions').countDocuments({});
  console.log(`subscriptions rows: ${subs}`);
} catch (error) {
  // Never print the connection string.
  console.log(
    'dry run failed:',
    error?.name,
    error?.message?.replace(/mongodb(\+srv)?:\/\/\S+/g, '<uri>'),
  );
  process.exitCode = 1;
} finally {
  await client.close();
}
