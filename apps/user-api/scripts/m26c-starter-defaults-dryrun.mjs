/**
 * M26c dry run (read only): what `20261126160000-m26cStarterDefaults` would
 * change on the database in `.env`, plus the `catalog_items` /
 * `catalog_price_changes` row counts. Prints no connection details.
 *
 * Run: node --env-file=.env scripts/m26c-starter-defaults-dryrun.mjs
 */
import { createRequire } from 'module';
import { MongoClient } from 'mongodb';

const require = createRequire(import.meta.url);
const {
  upgrade,
} = require('../migrations/20261126160000-m26cStarterDefaults.js');

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error('No Mongo URI in the environment');
  process.exit(1);
}
const client = new MongoClient(uri);
try {
  await client.connect();
  const db = client.db();
  const active = await db
    .collection('config_entries')
    .findOne({ key: 'starter', status: 'active' });
  console.log(
    'starter active:',
    active ? `v${active.version}` : 'none (the API seeds the defaults)',
    active ? JSON.stringify(active.payload) : '',
  );
  const next = upgrade(active?.payload);
  console.log('would add:', next ? JSON.stringify(next) : 'nothing');
  console.log(
    'catalog_items rows:',
    await db.collection('catalog_items').countDocuments(),
  );
  console.log(
    'catalog_price_changes rows:',
    await db.collection('catalog_price_changes').countDocuments(),
  );
} finally {
  await client.close();
}
