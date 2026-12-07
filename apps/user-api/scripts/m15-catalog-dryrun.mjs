// M15 catalog migration dry run: read only, prints what `migrate:up` would do.
// Run (inside backend/): node --env-file=.env scripts/m15-catalog-dryrun.mjs
import { createRequire } from 'node:module';
import { MongoClient } from 'mongodb';

const require = createRequire(import.meta.url);
const migration = require('../migrations/20261116130000-m15Catalog.js');

const client = new MongoClient(process.env.MONGODB_URI);
try {
  await client.connect();
  const db = client.db();
  const applied = await db
    .collection('migration_changelog')
    .findOne({ fileName: '20261116130000-m15Catalog.js' });
  const p = await migration.plan(db);
  console.log(
    `db: ${db.databaseName}; m15Catalog applied: ${Boolean(applied)}`,
  );
  console.log(JSON.stringify(p.counts, null, 1));
  console.log(
    'tag legacy:',
    p.steps.tag
      .map(({ item, row }) => `${item.code}=${row.assetType}:${row.assetId}`)
      .join(' '),
  );
  const renamed = p.steps.tag
    .filter(({ item, row }) => row.assetName?.en !== item.name)
    .map(
      ({ item, row }) =>
        `${item.code} "${row.assetName?.en}" -> "${item.name}"`,
    );
  console.log('renamed:', renamed.join('; ') || 'none');
  if (p.steps.clash.length)
    console.log('CLASHES:\n- ' + p.steps.clash.join('\n- '));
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
