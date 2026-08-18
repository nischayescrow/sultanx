/**
 * Converts one-config-per-car records into one-config-per-car-skin/theme.
 *
 * @param db {import('mongodb').Db}
 * @returns {Promise<void>}
 */
module.exports = {
  async up(db) {
    const configs = db.collection('car-configs');
    const docs = await configs.find({}).toArray();

    if (docs.length > 0) {
      await configs.bulkWrite(
        docs.map((doc) => {
          const loadout = {
            eqpDecals: Array.isArray(doc.eqpDecals) ? doc.eqpDecals : [],
            eqpRims: doc.eqpRims ?? 0,
            eqpExhaustFx: doc.eqpExhaustFx ?? 0,
            eqpUnderglow: doc.eqpUnderglow ?? 0,
            eqpPlateNumber: doc.eqpPlateNumber ?? 0,
            eqpDriftTail: doc.eqpDriftTail ?? 0,
            eqpEngineSound: doc.eqpEngineSound ?? 0,
            eqpHornSound: doc.eqpHornSound ?? 0,
          };

          return {
            updateOne: {
              filter: { _id: doc._id },
              update: {
                $set: {
                  skinAssetId: doc.skinAssetId ?? doc.eqpCarSkins ?? 0,
                  defaultConfig: doc.defaultConfig ?? loadout,
                },
                $unset: { eqpCarSkins: '' },
              },
            },
          };
        }),
      );
    }

    const indexes = await configs.indexes();
    if (indexes.some((index) => index.name === 'userId_1_assetId_1')) {
      await configs.dropIndex('userId_1_assetId_1');
    }
    await configs.createIndex(
      { userId: 1, assetId: 1, skinAssetId: 1 },
      { unique: true },
    );
  },

  async down(db) {
    const configs = db.collection('car-configs');
    const docs = await configs.find({}).sort({ createdAt: 1 }).toArray();
    const seen = new Set();
    const removeIds = [];

    for (const doc of docs) {
      const key = `${doc.userId}:${doc.assetId}`;
      if (seen.has(key)) {
        removeIds.push(doc._id);
        continue;
      }
      seen.add(key);
      await configs.updateOne(
        { _id: doc._id },
        {
          $set: { eqpCarSkins: doc.skinAssetId ?? 0 },
          $unset: { skinAssetId: '', defaultConfig: '' },
        },
      );
    }

    if (removeIds.length > 0) {
      await configs.deleteMany({ _id: { $in: removeIds } });
    }
    await configs.dropIndex('userId_1_assetId_1_skinAssetId_1');
    await configs.createIndex(
      { userId: 1, assetId: 1 },
      { unique: true },
    );
  },
};
