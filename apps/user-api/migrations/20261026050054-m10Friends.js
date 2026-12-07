/**
 * M10 Friends, Recent Players, Block/Report (Friend System FINAL 2026-10-20):
 * - friend-req: `expiresAt` = createdAt + 30 days on pending rows (R8) and
 *   its TTL index. Pending rows older than 30 days are removed by Mongo once
 *   the index exists (they had expired under R8). Plus the cap-count indexes.
 * - recent-players: each player now owns their own last 50 (R17). Old rows
 *   were one per pair; the missing reverse row is added (marked `m10Mirror`),
 *   `metAt` is filled from `createdAt`, and each list is trimmed to 50.
 * - New collections player_blocks, report_cases, player_reports: indexes only.
 * Idempotent; `down` drops the indexes and the mirrored rows (expired
 * requests deleted by the TTL index cannot come back).
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const TTL_DAYS = 30;
const RECENT_CAP = 50;

const INDEXES = [
  {
    coll: 'friend-req',
    keys: { expiresAt: 1 },
    options: { name: 'friend_req_expires_ttl', expireAfterSeconds: 0 },
  },
  {
    coll: 'friend-req',
    keys: { receiverId: 1, status: 1 },
    options: { name: 'friend_req_receiver_status' },
  },
  {
    coll: 'friend-req',
    keys: { senderId: 1, status: 1 },
    options: { name: 'friend_req_sender_status' },
  },
  {
    coll: 'recent-players',
    keys: { userId: 1, metAt: -1 },
    options: { name: 'userId_metAt' },
  },
  {
    coll: 'player_blocks',
    keys: { blockerId: 1, blockedId: 1 },
    options: { name: 'blocker_blocked_unique', unique: true },
  },
  {
    coll: 'player_blocks',
    keys: { blockedId: 1 },
    options: { name: 'blocked_1' },
  },
  {
    coll: 'report_cases',
    keys: { reportedId: 1, reason: 1 },
    options: {
      name: 'open_case_per_player_reason',
      unique: true,
      partialFilterExpression: { status: 'open' },
    },
  },
  {
    coll: 'report_cases',
    keys: { status: 1, reason: 1, firstReportedAt: 1 },
    options: { name: 'queue_status_reason_oldest' },
  },
  {
    coll: 'player_reports',
    keys: { caseId: 1, reporterId: 1 },
    options: { name: 'case_reporter_unique', unique: true },
  },
  {
    coll: 'player_reports',
    keys: { reporterId: 1 },
    options: { name: 'reporter_1' },
  },
];

async function hasIndex(db, coll, name) {
  const exists = await db.listCollections({ name: coll }).hasNext();
  if (!exists) return false;
  const indexes = await db.collection(coll).indexes();
  return indexes.some((idx) => idx.name === name);
}

async function backfillRequestExpiry(db) {
  const coll = db.collection('friend-req');
  const cursor = coll.find(
    { status: { $in: [0, 2] }, expiresAt: { $exists: false } },
    { projection: { _id: 1, createdAt: 1 } },
  );
  const ops = [];
  for await (const doc of cursor) {
    const created = doc.createdAt ? new Date(doc.createdAt) : new Date();
    ops.push({
      updateOne: {
        filter: { _id: doc._id },
        update: {
          $set: { expiresAt: new Date(created.getTime() + TTL_DAYS * DAY_MS) },
        },
      },
    });
    if (ops.length >= 500) await coll.bulkWrite(ops.splice(0));
  }
  if (ops.length) await coll.bulkWrite(ops);
}

async function directRecentPlayers(db) {
  const coll = db.collection('recent-players');
  await coll.updateMany({ metAt: { $exists: false } }, [
    { $set: { metAt: { $ifNull: ['$createdAt', '$$NOW'] } } },
  ]);

  const cursor = coll.find(
    { m10Mirror: { $ne: true } },
    {
      projection: {
        userId: 1,
        recentPlayerId: 1,
        metAt: 1,
        createdAt: 1,
        recentActivity: 1,
      },
    },
  );
  const owners = new Map();
  for await (const row of cursor) {
    owners.set(String(row.userId), row.userId);
    owners.set(String(row.recentPlayerId), row.recentPlayerId);
    await coll.updateOne(
      { userId: row.recentPlayerId, recentPlayerId: row.userId },
      {
        $setOnInsert: {
          userId: row.recentPlayerId,
          recentPlayerId: row.userId,
          recentActivity: row.recentActivity ?? 1,
          metAt: row.metAt,
          gameModeId: null,
          m10Mirror: true,
          createdAt: row.createdAt ?? new Date(),
          updatedAt: new Date(),
        },
      },
      { upsert: true },
    );
  }

  // Each player keeps their newest 50 (R17).
  for (const ownerId of owners.values()) {
    const stale = await coll
      .find({ userId: ownerId })
      .sort({ metAt: -1, createdAt: -1, _id: -1 })
      .skip(RECENT_CAP)
      .project({ _id: 1 })
      .toArray();
    if (stale.length) {
      await coll.deleteMany({ _id: { $in: stale.map((r) => r._id) } });
    }
  }
}

module.exports = {
  async up(db) {
    await backfillRequestExpiry(db);
    await directRecentPlayers(db);
    for (const { coll, keys, options } of INDEXES) {
      if (!(await hasIndex(db, coll, options.name))) {
        await db.collection(coll).createIndex(keys, options);
      }
    }
  },

  async down(db) {
    for (const { coll, options } of INDEXES) {
      if (await hasIndex(db, coll, options.name)) {
        await db.collection(coll).dropIndex(options.name);
      }
    }
    await db.collection('recent-players').deleteMany({ m10Mirror: true });
    await db
      .collection('friend-req')
      .updateMany({ status: 2 }, { $set: { status: 0 } });
  },
};
