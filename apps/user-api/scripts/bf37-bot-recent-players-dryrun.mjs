// BF37 dry run: read only. Recent Players rows that hold a bot (either side), which the cleanup would delete.
// Bots are never Recent Players (Game Modes #39; RecentPlayerService.recordEncounter refuses them since BF37).
// Run (inside backend/): node --env-file=.env scripts/bf37-bot-recent-players-dryrun.mjs
import { MongoClient } from 'mongodb';

const client = new MongoClient(process.env.MONGODB_URI);
try {
  await client.connect();
  const db = client.db();
  const bots = (
    await db
      .collection('bot_accounts')
      .find({}, { projection: { userId: 1 } })
      .toArray()
  ).map((b) => b.userId);
  const filter = {
    $or: [{ userId: { $in: bots } }, { recentPlayerId: { $in: bots } }],
  };
  const recent = db.collection('recent-players');
  const [total, withBot, owners, botsSeen, newest] = await Promise.all([
    recent.estimatedDocumentCount(),
    recent.countDocuments(filter),
    recent.distinct('userId', {
      userId: { $nin: bots },
      recentPlayerId: { $in: bots },
    }),
    recent.distinct('recentPlayerId', { recentPlayerId: { $in: bots } }),
    recent
      .find(filter, { projection: { metAt: 1, createdAt: 1 } })
      .sort({ metAt: -1, createdAt: -1 })
      .limit(1)
      .toArray(),
  ]);
  const botOwned = await recent.countDocuments({ userId: { $in: bots } });
  console.log(`db: ${db.databaseName}`);
  console.log(
    JSON.stringify(
      {
        bot_accounts: bots.length,
        recent_rows_total: total,
        rows_with_a_bot: withBot,
        rows_owned_by_a_bot: botOwned,
        rows_listing_a_bot_for_a_captain: withBot - botOwned,
        captains_with_a_bot_on_their_list: owners.length,
        distinct_bots_listed: botsSeen.length,
        newest_bot_row: newest[0]?.metAt ?? newest[0]?.createdAt ?? null,
      },
      null,
      1,
    ),
  );
  console.log(
    `cleanup would: delete ${withBot} rows; drop ${owners.length + botsSeen.length} keys recentPlayersData:user:<id> (no other writes)`,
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
