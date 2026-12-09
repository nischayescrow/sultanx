// BF44 HUD layout migration dry run: read only, prints what `migrate:up` would do.
// Run (inside backend/): node --env-file=.env scripts/bf44-hud-layout-dryrun.mjs
import { createRequire } from 'node:module';
import { MongoClient } from 'mongodb';

const require = createRequire(import.meta.url);
const FILE = '20261209120000-bf44HudLayout.js';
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
    `db: ${db.databaseName}; bf44HudLayout applied: ${Boolean(applied)}`,
  );
  console.log(JSON.stringify(p.counts, null, 1));
  console.log(
    'mirrored layout:',
    p.items.map((i) => `${i.id}=${i.anchor}(${i.x},${i.y})`).join(' '),
  );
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
