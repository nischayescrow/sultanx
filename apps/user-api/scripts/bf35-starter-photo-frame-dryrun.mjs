// BF35 starter photo / frame migration dry run: read only, prints what `migrate:up` would do.
// Run (inside backend/): node --env-file=.env scripts/bf35-starter-photo-frame-dryrun.mjs
import { createRequire } from 'node:module';
import { MongoClient } from 'mongodb';

const require = createRequire(import.meta.url);
const FILE = '20261202120000-bf35StarterPhotoFrame.js';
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
    `db: ${db.databaseName}; bf35StarterPhotoFrame applied: ${Boolean(applied)}`,
  );
  console.log(JSON.stringify(p.counts, null, 1));
  console.log(
    'catalog rows: insert',
    p.rows.insert
      .map(({ item }) => `${item.code}=${item.type}:${item.assetId}`)
      .join(' ') || 'none',
    '| update',
    p.rows.update.map(({ item }) => item.code).join(' ') || 'none',
    '| retire',
    p.rows.retire
      .map(
        ({ item, row }) =>
          `${item.code} (row ${row.assetType}:${row.assetId} "${row.assetName?.en}")`,
      )
      .join(' ') || 'none',
  );
  if (p.rows.clash.length)
    console.log('CLASHES:\n- ' + p.rows.clash.join('\n- '));
  // equipped values that will be replaced (null / missing / negative only)
  const was = {};
  for (const a of p.accounts) {
    if (a.equipPhoto)
      was[`photo:${a.was.eqpAvatar}`] =
        (was[`photo:${a.was.eqpAvatar}`] ?? 0) + 1;
    if (a.equipFrame)
      was[`frame:${a.was.eqpAvatarFrame}`] =
        (was[`frame:${a.was.eqpAvatarFrame}`] ?? 0) + 1;
  }
  console.log('empty slots equipped (value before):', JSON.stringify(was));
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
