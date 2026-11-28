/**
 * BF33 dry run (read only): what `20261128120000-bf33StoreDrop02Jan7` would
 * change in the active `store` config on the database in `.env`, plus the
 * current drop list and whether the BF28 migration ran. Prints no
 * connection details.
 *
 * Run: node --env-file=.env scripts/bf33-store-drop02-dryrun.mjs
 */
import { createRequire } from 'module';
import { MongoClient } from 'mongodb';

const require = createRequire(import.meta.url);
const { plan } = require('../migrations/20261128120000-bf33StoreDrop02Jan7.js');

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error('No Mongo URI in the environment');
  process.exit(1);
}
const client = new MongoClient(uri);
try {
  await client.connect();
  const db = client.db();
  const p = await plan(db);
  console.log('store active:', p.active ? `v${p.active.version}` : 'none');
  for (const d of p.activeRow?.payload?.drops ?? []) {
    console.log(`  ${d.id} ${d.at} ${d.name} [${d.cars.join(', ')}]`);
  }
  console.log(
    'drop hour (GST):',
    p.activeRow?.payload?.drop_hour_gst ?? 'n/a',
    '· weekday:',
    p.activeRow?.payload?.drop_weekday ?? 'n/a',
  );
  console.log(
    'would change:',
    p.change ? JSON.stringify(p.change) : `nothing (${p.why})`,
  );
  const ran = await db
    .collection('migration_changelog')
    .find({ fileName: /bf28StoreDrop01Launch|bf33StoreDrop02Jan7/ })
    .project({ _id: 0, fileName: 1, appliedAt: 1 })
    .toArray();
  console.log('changelog:', JSON.stringify(ran));
} finally {
  await client.close();
}
