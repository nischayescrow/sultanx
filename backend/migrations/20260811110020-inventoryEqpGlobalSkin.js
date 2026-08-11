require('dotenv/config');

/**
 * Adds player-inventory.eqpGlobalSkin and backfills it from the equipped
 * car's car-config.eqpCarSkins (or null when empty / missing).
 */

async function flushRedis() {
  const Redis = require('ioredis');

  const redis = new Redis({
    host: process.env.REDIS_HOST,
    port: Number(process.env.REDIS_PORT || 6379),
    password: process.env.REDIS_PASSWORD || undefined,
    keyPrefix: process.env.REDIS_KEY_PREFIX || '',
    lazyConnect: true,
  });

  try {
    await redis.connect();
    const prefix = process.env.REDIS_KEY_PREFIX || '';
    const patterns = [
      'playerInventoryData:*',
      'carConfigData:*',
    ];

    for (const pattern of patterns) {
      const stream = redis.scanStream({ match: prefix + pattern, count: 200 });

      for await (const keys of stream) {
        if (!keys.length) continue;

        await redis.unlink(
          ...keys.map((key) =>
            key.startsWith(prefix) ? key.slice(prefix.length) : key,
          ),
        );
      }
    }

    console.log('Flushed inventory and car-config Redis caches');
  } finally {
    await redis.quit().catch(() => {});
  }
}

module.exports = {
  async up(db) {
    const inventories = db.collection('player-inventory');
    const carConfigs = db.collection('car-config');

    const cursor = inventories.find({
      $or: [
        { eqpGlobalSkin: { $exists: false } },
        { eqpGlobalSkin: null },
      ],
    });

    let ops = [];
    let migrated = 0;

    const flush = async () => {
      if (!ops.length) return;
      await inventories.bulkWrite(ops, { ordered: false });
      ops = [];
    };

    while (await cursor.hasNext()) {
      const inventory = await cursor.next();
      const equippedCar = inventory.eqpCar;
      let eqpGlobalSkin = null;

      if (typeof equippedCar === 'number') {
        const config = await carConfigs.findOne(
          { userId: inventory.userId, assetId: equippedCar },
          { projection: { eqpCarSkins: 1 } },
        );

        if (
          config &&
          typeof config.eqpCarSkins === 'number' &&
          config.eqpCarSkins > 0
        ) {
          eqpGlobalSkin = config.eqpCarSkins;
        }
      }

      ops.push({
        updateOne: {
          filter: { _id: inventory._id },
          update: { $set: { eqpGlobalSkin } },
        },
      });
      migrated += 1;

      if (ops.length >= 500) {
        await flush();
      }
    }

    await flush();
    console.log(`Backfilled eqpGlobalSkin on ${migrated} inventories`);
    await flushRedis();
  },

  async down(db) {
    await db.collection('player-inventory').updateMany(
      {},
      { $unset: { eqpGlobalSkin: '' } },
    );
    await flushRedis();
  },
};
