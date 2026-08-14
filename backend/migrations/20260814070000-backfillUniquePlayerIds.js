require('dotenv/config');

const { randomInt } = require('crypto');

const PLAYER_ID_PATTERN = /^\d{10}$/;
const PLAYER_ID_INDEX_NAME = 'playerId_1';
const REDIS_KEY_PREFIX = 'driftgame:';
const BACKUP_COLLECTION_NAME =
  'migration_20260814070000_playerId_backfill_backup';

function generatePlayerId(usedPlayerIds) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const playerId = randomInt(0, 10_000_000_000).toString().padStart(10, '0');

    if (!usedPlayerIds.has(playerId)) {
      usedPlayerIds.add(playerId);
      return playerId;
    }
  }

  throw new Error('Unable to generate a unique 10-digit playerId');
}

async function flushUserCaches() {
  const Redis = require('ioredis');

  const redis = new Redis({
    host: process.env.REDIS_HOST,
    port: Number(process.env.REDIS_PORT || 6379),
    username: process.env.REDIS_USERNAME,
    password: process.env.REDIS_PASSWORD,
    keyPrefix: REDIS_KEY_PREFIX,
    lazyConnect: true,
    maxRetriesPerRequest: 2,
  });

  try {
    await redis.connect();
    const stream = redis.scanStream({
      match: `${REDIS_KEY_PREFIX}userData:*`,
      count: 200,
    });

    for await (const keys of stream) {
      if (!keys.length) continue;

      await redis.unlink(
        ...keys.map((key) =>
          key.startsWith(REDIS_KEY_PREFIX)
            ? key.slice(REDIS_KEY_PREFIX.length)
            : key,
        ),
      );
    }

    console.log('Flushed user Redis caches');
  } finally {
    await redis.quit().catch(() => {});
  }
}

async function ensureUniquePlayerIdIndex(users) {
  const indexes = await users.indexes();
  const playerIdIndexes = indexes.filter(
    (index) => Object.keys(index.key).length === 1 && index.key.playerId === 1,
  );

  for (const index of playerIdIndexes) {
    if (index.unique) return;
    await users.dropIndex(index.name);
  }

  await users.createIndex(
    { playerId: 1 },
    { unique: true, name: PLAYER_ID_INDEX_NAME },
  );
}

module.exports = {
  /**
   * Backfills missing, invalid, or duplicate playerIds and enforces uniqueness.
   *
   * Run this migration while user creation is paused so an application write
   * cannot race the backfill before the unique index is created.
   *
   * @param db {import('mongodb').Db}
   * @returns {Promise<void>}
   */
  async up(db) {
    const users = db.collection('users');
    const backup = db.collection(BACKUP_COLLECTION_NAME);
    const cursor = users
      .find({}, { projection: { playerId: 1 } })
      .sort({ _id: 1 });

    const usedPlayerIds = new Set();
    let operations = [];
    let backupOperations = [];
    let migrated = 0;

    const flush = async () => {
      if (!operations.length) return;
      await backup.bulkWrite(backupOperations, { ordered: false });
      await users.bulkWrite(operations, { ordered: true });
      operations = [];
      backupOperations = [];
    };

    while (await cursor.hasNext()) {
      const user = await cursor.next();
      const hasValidUniquePlayerId =
        typeof user.playerId === 'string' &&
        PLAYER_ID_PATTERN.test(user.playerId) &&
        !usedPlayerIds.has(user.playerId);

      if (hasValidUniquePlayerId) {
        usedPlayerIds.add(user.playerId);
        continue;
      }

      backupOperations.push({
        updateOne: {
          filter: { userId: user._id },
          update: {
            $setOnInsert: {
              userId: user._id,
              hadPlayerId: Object.prototype.hasOwnProperty.call(
                user,
                'playerId',
              ),
              ...(Object.prototype.hasOwnProperty.call(user, 'playerId')
                ? { previousPlayerId: user.playerId }
                : {}),
            },
          },
          upsert: true,
        },
      });

      operations.push({
        updateOne: {
          filter: { _id: user._id },
          update: {
            $set: {
              playerId: generatePlayerId(usedPlayerIds),
              updatedAt: new Date(),
            },
          },
        },
      });
      migrated += 1;

      if (operations.length >= 500) {
        await flush();
      }
    }

    await flush();
    await backup.createIndex(
      { userId: 1 },
      {
        unique: true,
        name: 'userId_1',
      },
    );

    const invalidCount = await users.countDocuments({
      playerId: { $not: PLAYER_ID_PATTERN },
    });
    const duplicatePlayerIds = await users
      .aggregate([
        { $group: { _id: '$playerId', count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
        { $limit: 1 },
      ])
      .toArray();

    if (invalidCount > 0 || duplicatePlayerIds.length > 0) {
      throw new Error(
        `playerId backfill verification failed: ${invalidCount} invalid, ` +
          `${duplicatePlayerIds.length ? 'duplicates found' : 'no duplicates'}`,
      );
    }

    await ensureUniquePlayerIdIndex(users);
    await flushUserCaches();

    console.log(`Backfilled playerId on ${migrated} users`);
  },

  /**
   * Rolls the feature back completely. Do not run while application code still
   * requires playerId.
   *
   * @param db {import('mongodb').Db}
   * @returns {Promise<void>}
   */
  async down(db) {
    const users = db.collection('users');
    const backup = db.collection(BACKUP_COLLECTION_NAME);
    const indexes = await users.indexes();
    const playerIdIndex = indexes.find(
      (index) =>
        Object.keys(index.key).length === 1 && index.key.playerId === 1,
    );

    if (playerIdIndex) {
      await users.dropIndex(playerIdIndex.name);
    }

    const cursor = backup.find({});
    let operations = [];

    const flush = async () => {
      if (!operations.length) return;
      await users.bulkWrite(operations, { ordered: true });
      operations = [];
    };

    while (await cursor.hasNext()) {
      const entry = await cursor.next();
      operations.push({
        updateOne: {
          filter: { _id: entry.userId },
          update: entry.hadPlayerId
            ? { $set: { playerId: entry.previousPlayerId } }
            : { $unset: { playerId: '' } },
        },
      });

      if (operations.length >= 500) {
        await flush();
      }
    }

    await flush();
    await backup.drop().catch((error) => {
      if (error?.codeName !== 'NamespaceNotFound') throw error;
    });
    await flushUserCaches();
  },
};
