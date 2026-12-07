// BF37 cleanup: deletes the Recent Players rows that hold a bot (either side) and drops the cached lists
// (recentPlayersData:user:<id>) of every account on those rows. Bots are never Recent Players (Game Modes #39;
// RecentPlayerService.recordEncounter refuses them since BF37). Nothing else is written.
// Prints counts only, never the Mongo URI or the Redis host / user / password.
//
//   node --env-file=.env scripts/bf37-bot-recent-players-cleanup.mjs         (count only)
//   node --env-file=.env scripts/bf37-bot-recent-players-cleanup.mjs --yes   (delete; dev, on the user's OK)
import { MongoClient } from 'mongodb';
import Redis from 'ioredis';

const PREFIX = 'driftgame:';
const doDelete = process.argv.includes('--yes');
const safe = (err) =>
  `${err?.name ?? 'Error'} ${err?.code ?? ''} ${err?.message?.replace(/mongodb(\+srv)?:\/\/\S+/g, '<uri>') ?? ''}`.trim();

const client = new MongoClient(process.env.MONGODB_URI);
const redis = new Redis({
  host: process.env.REDIS_HOST,
  port: parseInt(process.env.REDIS_PORT ?? '6379', 10),
  username: process.env.REDIS_USERNAME,
  password: process.env.REDIS_PASSWORD,
  lazyConnect: true,
  maxRetriesPerRequest: 1,
  retryStrategy: () => null,
});
// ioredis errors can carry the AUTH args: print the error kind only.
redis.on('error', (err) =>
  console.error('redis error:', `${err?.name ?? 'Error'} ${err?.code ?? ''}`),
);

try {
  await client.connect();
  const db = client.db();
  const bots = (
    await db
      .collection('bot_accounts')
      .find({}, { projection: { userId: 1 } })
      .toArray()
  ).map((b) => b.userId);
  const recent = db.collection('recent-players');
  const filter = {
    $or: [{ userId: { $in: bots } }, { recentPlayerId: { $in: bots } }],
  };
  const rows = await recent
    .find(filter, { projection: { userId: 1, recentPlayerId: 1 } })
    .toArray();
  const owners = new Set();
  for (const r of rows) {
    owners.add(String(r.userId));
    owners.add(String(r.recentPlayerId));
  }
  const keys = [...owners].map((id) => `${PREFIX}recentPlayersData:user:${id}`);
  console.log(
    `db: ${db.databaseName}; bots ${bots.length}; rows with a bot ${rows.length}; cache keys ${keys.length}`,
  );
  if (!doDelete) {
    console.log('dry run (pass --yes to delete)');
  } else {
    const del = await recent.deleteMany({
      _id: { $in: rows.map((r) => r._id) },
    });
    await redis.connect();
    let dropped = 0;
    for (let i = 0; i < keys.length; i += 200)
      dropped += await redis.unlink(...keys.slice(i, i + 200));
    const left = await recent.countDocuments(filter);
    console.log(
      `deleted rows ${del.deletedCount}; cache keys dropped ${dropped}; rows with a bot left ${left}`,
    );
  }
} catch (err) {
  console.error('failed:', safe(err));
  process.exitCode = 1;
} finally {
  await client.close();
  redis.disconnect();
}
