// M20 · Maulik §42.6: drop the old plate-lease indexes on `plate_auctions`
// (plateAssetId_1_seasonId_1, plateAssetId_1, seasonId_1) if a pre-M20
// service built them again. Dev only, until dev runs the M20 code alone.
//
// Dry run by default (read only): prints the DB name and what it would drop.
// `--apply` drops only the old names it finds; run it only with Maulik's OK,
// each time the index comes back. Refused when NODE_ENV=production or when
// the DB name looks like production. One Mongo client, no AppModule.
//
// Run inside backend/ with the dev .env:
//   node --env-file=.env scripts/m20-drop-old-auction-indexes.mjs           (dry run)
//   node --env-file=.env scripts/m20-drop-old-auction-indexes.mjs --apply   (drops)
import { createRequire } from 'node:module';
import { MongoClient } from 'mongodb';

const require = createRequire(import.meta.url);
const migration = require('../migrations/20261120120000-m20DropOldAuctionIndexes.js');

const apply = process.argv.includes('--apply');

/** Never print the connection string. */
const safe = (error) =>
  String(error?.message ?? '').replace(/mongodb(\+srv)?:\/\/\S+/g, '<uri>');

if (process.env.NODE_ENV === 'production') {
  console.log('dev only: refused with NODE_ENV=production');
  process.exit(1);
}
if (!process.env.MONGODB_URI) {
  console.log('MONGODB_URI is not set (run with --env-file=.env)');
  process.exit(1);
}

const client = new MongoClient(process.env.MONGODB_URI);
try {
  await client.connect();
  const db = client.db();
  if (/prod/i.test(db.databaseName)) {
    console.log(`dev only: refused on db ${db.databaseName}`);
    process.exitCode = 1;
  } else {
    const { drop } = await migration.plan(db);
    console.log(`db: ${db.databaseName}; mode: ${apply ? 'apply' : 'dry run'}`);
    if (!apply) {
      console.log(`would drop: ${drop.length ? drop.join(', ') : 'none'}`);
    } else if (!drop.length) {
      console.log('dropped: none (no old index found)');
    } else {
      await migration.up(db);
      const left = (await migration.plan(db)).drop;
      console.log(
        `old indexes left: ${left.length ? left.join(', ') : 'none'}`,
      );
      if (left.length) process.exitCode = 1;
    }
  }
} catch (error) {
  console.log('failed:', error?.name, safe(error));
  process.exitCode = 1;
} finally {
  await client.close();
}
