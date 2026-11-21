// M21 Username unique index dry run: read only, prints the duplicate Usernames
// (ignoring case) that would stop `migrate:up`, and whether the index exists.
// Run (inside backend/): node --env-file=.env scripts/m21-username-unique-dryrun.mjs
import { createRequire } from 'node:module';
import { MongoClient } from 'mongodb';

const require = createRequire(import.meta.url);
const FILE = '20261121100000-m21UsernameUnique.js';
const migration = require(`../migrations/${FILE}`);

const client = new MongoClient(process.env.MONGODB_URI);
try {
  await client.connect();
  const db = client.db();
  const applied = await db
    .collection('migration_changelog')
    .findOne({ fileName: FILE });
  const users = await db.collection('users').countDocuments({});
  const { present, duplicates } = await migration.plan(db);
  console.log(
    `db: ${db.databaseName}; users: ${users}; m21UsernameUnique applied: ${Boolean(applied)}; index present: ${present}`,
  );
  console.log(`duplicate groups: ${duplicates.length}`);
  for (const d of duplicates.slice(0, 100)) {
    console.log(
      `  ${JSON.stringify(d.name)} x${d.count}: ${d.players.join(', ')}`,
    );
  }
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
