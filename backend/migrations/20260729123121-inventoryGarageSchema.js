require('dotenv/config');

/**
 * Garage inventory rewrite.
 *
 * - Slims every embedded inventory asset to { assetId, isNew }.
 * - Adds the new owned/equipped garage categories.
 * - Adds the new per-car loadout slots and backfills missing car-configs.
 * - Mirrors metaData.carAssetRefId into metaData.parentAssetId on the catalog.
 * - Folds the removed decal_pack asset type into decal.
 */

const OWN_FIELDS = [
  'ownCharacters',
  'ownAvatars',
  'ownAvatarFrames',
  'ownNameCards',
  'ownNameFrames',
  'ownTitles',
  'ownPlayerTitles',
  'ownBadges',
  'ownPlayerEmotes',
  'ownVictorySprays',
  'ownCompanions',
  'ownCars',
  'ownCarSkins',
  'ownRims',
  'ownDecals',
  'ownExhaustFx',
  'ownUnderglows',
  'ownPlateDecos',
  'ownPlateNumbers',
  'ownDriftTails',
  'ownEngineSounds',
  'ownHornSounds',
];

const SINGLE_EQP_FIELDS = [
  'eqpCharacter',
  'eqpAvatar',
  'eqpAvatarFrame',
  'eqpNameCard',
  'eqpNameFrame',
  'eqpTitle',
  'eqpPlayerTitle',
  'eqpVictorySpray',
  'eqpCompanion',
  'eqpCar',
];

const SLOT_EQP_FIELDS = {
  eqpBadges: [1, 2, 3],
  eqpPlayerEmotes: [1, 2, 3, 4, 5],
};

const CAR_NUMBER_SLOTS = [
  'eqpRims',
  'eqpCarSkins',
  'eqpExhaustFx',
  'eqpUnderglow',
  'eqpPlateDeco',
  'eqpPlateNumber',
  'eqpDriftTail',
  'eqpEngineSound',
  'eqpHornSound',
];

const slimAsset = (asset) => {
  if (!asset || typeof asset !== 'object' || asset.assetId === undefined) {
    return null;
  }

  return { assetId: asset.assetId, isNew: Boolean(asset.isNew) };
};

async function flushRedis() {
  const Redis = require('ioredis');

  const redis = new Redis({
    host: process.env.REDIS_HOST,
    port: Number(process.env.REDIS_PORT),
    username: process.env.REDIS_USERNAME,
    password: process.env.REDIS_PASSWORD,
    keyPrefix: 'driftgame:',
    lazyConnect: true,
    maxRetriesPerRequest: 2,
  });

  const prefix = 'driftgame:';
  const patterns = [
    'playerInventoryData:*',
    'carConfigData:*',
    'assetData:*',
    'userData:*',
  ];

  try {
    await redis.connect();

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

    console.log('Flushed inventory, car-config and catalog Redis caches');
  } finally {
    await redis.quit().catch(() => {});
  }
}

async function migrateInventories(db) {
  const cursor = db.collection('player-inventory').find({});
  let ops = [];
  let migrated = 0;

  const flush = async () => {
    if (!ops.length) return;
    await db.collection('player-inventory').bulkWrite(ops, { ordered: false });
    ops = [];
  };

  while (await cursor.hasNext()) {
    const doc = await cursor.next();
    const set = {};

    for (const field of OWN_FIELDS) {
      set[field] = (doc[field] ?? []).map(slimAsset).filter(Boolean);
    }

    for (const field of SINGLE_EQP_FIELDS) {
      set[field] = slimAsset(doc[field]);
    }

    for (const [field, slots] of Object.entries(SLOT_EQP_FIELDS)) {
      const current = doc[field] ?? {};

      set[field] = Object.fromEntries(
        slots.map((slot) => [slot, slimAsset(current[slot])]),
      );
    }

    ops.push({ updateOne: { filter: { _id: doc._id }, update: { $set: set } } });
    migrated += 1;

    if (ops.length >= 500) await flush();
  }

  await flush();
  console.log(`Migrated ${migrated} player inventories`);
}

async function migrateCarConfigs(db) {
  const defaults = {};
  for (const slot of CAR_NUMBER_SLOTS) {
    defaults[slot] = 0;
  }

  for (const [slot, value] of Object.entries({ ...defaults, eqpDecals: [] })) {
    await db
      .collection('car-configs')
      .updateMany({ [slot]: { $exists: false } }, { $set: { [slot]: value } });
  }

  const [inventories, configs] = await Promise.all([
    db
      .collection('player-inventory')
      .find({}, { projection: { userId: 1, ownCars: 1 } })
      .toArray(),
    db
      .collection('car-configs')
      .find({}, { projection: { userId: 1, assetId: 1 } })
      .toArray(),
  ]);

  const existing = new Set(
    configs.map((config) => `${config.userId}:${config.assetId}`),
  );

  const missing = [];
  const now = new Date();

  for (const inventory of inventories) {
    for (const car of inventory.ownCars ?? []) {
      if (existing.has(`${inventory.userId}:${car.assetId}`)) continue;

      missing.push({
        userId: inventory.userId,
        assetId: car.assetId,
        eqpDecals: [],
        ...defaults,
        createdAt: now,
        updatedAt: now,
      });

      existing.add(`${inventory.userId}:${car.assetId}`);
    }
  }

  if (missing.length) {
    await db.collection('car-configs').insertMany(missing, { ordered: false });
  }

  console.log(
    `Car-config slots backfilled, ${missing.length} missing configs created`,
  );
}

async function backfillParentAssetId(db) {
  const assetData = db.collection('assetData');

  const children = await assetData
    .find(
      { 'metaData.carAssetRefId': { $exists: true, $ne: null } },
      { projection: { 'metaData.carAssetRefId': 1 } },
    )
    .toArray();

  if (!children.length) {
    console.log('No assets with metaData.carAssetRefId to backfill');
    return;
  }

  const parents = await assetData
    .find(
      { _id: { $in: children.map((child) => child.metaData.carAssetRefId) } },
      { projection: { assetId: 1 } },
    )
    .toArray();

  const parentAssetIdById = new Map(
    parents.map((parent) => [String(parent._id), parent.assetId]),
  );

  const ops = [];

  for (const child of children) {
    const parentAssetId = parentAssetIdById.get(
      String(child.metaData.carAssetRefId),
    );

    if (parentAssetId === undefined) continue;

    ops.push({
      updateOne: {
        filter: { _id: child._id },
        update: { $set: { 'metaData.parentAssetId': parentAssetId } },
      },
    });
  }

  if (ops.length) {
    await assetData.bulkWrite(ops, { ordered: false });
  }

  console.log(`Backfilled metaData.parentAssetId on ${ops.length} assets`);
}

async function removeDecalPack(db) {
  const assetData = db.collection('assetData');

  const packs = await assetData
    .find({ assetType: 'decal_pack' }, { projection: { assetId: 1 } })
    .toArray();

  if (packs.length) {
    const decals = await assetData
      .find({ assetType: 'decal' }, { projection: { assetId: 1 } })
      .toArray();

    const decalIds = new Set(decals.map((decal) => decal.assetId));
    const collisions = packs
      .filter((pack) => decalIds.has(pack.assetId))
      .map((pack) => pack.assetId);

    if (collisions.length) {
      throw new Error(
        `Cannot convert decal_pack to decal: assetId collision for [${collisions.join(', ')}]. Reassign these assetIds first.`,
      );
    }

    await assetData.updateMany(
      { assetType: 'decal_pack' },
      { $set: { assetType: 'decal' } },
    );
  }

  const trxns = await db
    .collection('game-data-transactions')
    .updateMany({ assetType: 'decal_pack' }, { $set: { assetType: 'decal' } });

  console.log(
    `Converted ${packs.length} decal_pack assets and ${trxns.modifiedCount} transactions to decal`,
  );
}

module.exports = {
  /**
   * @param db {import('mongodb').Db}
   * @param client {import('mongodb').MongoClient}
   * @returns {Promise<void>}
   */
  async up(db, client) {
    await removeDecalPack(db);
    await backfillParentAssetId(db);
    await migrateInventories(db);
    await migrateCarConfigs(db);
    await flushRedis();
  },

  /**
   * @param db {import('mongodb').Db}
   * @param client {import('mongodb').MongoClient}
   * @returns {Promise<void>}
   */
  async down(db, client) {
    await db.collection('player-inventory').updateMany(
      {},
      {
        $unset: {
          ownAvatars: '',
          ownNameCards: '',
          ownPlayerTitles: '',
          ownPlayerEmotes: '',
          ownVictorySprays: '',
          ownCompanions: '',
          ownExhaustFx: '',
          ownUnderglows: '',
          ownPlateDecos: '',
          ownPlateNumbers: '',
          ownDriftTails: '',
          ownEngineSounds: '',
          ownHornSounds: '',
          eqpAvatar: '',
          eqpNameCard: '',
          eqpPlayerTitle: '',
          eqpPlayerEmotes: '',
          eqpVictorySpray: '',
          eqpCompanion: '',
        },
      },
    );

    await db.collection('car-configs').updateMany(
      {},
      {
        $unset: {
          eqpExhaustFx: '',
          eqpUnderglow: '',
          eqpPlateDeco: '',
          eqpPlateNumber: '',
          eqpDriftTail: '',
          eqpEngineSound: '',
          eqpHornSound: '',
        },
      },
    );

    await db
      .collection('assetData')
      .updateMany({}, { $unset: { 'metaData.parentAssetId': '' } });

    await flushRedis();
  },
};
