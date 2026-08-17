/**
 * Renames car-config.assetId to carAssetId and converts equipped decal ids
 * into placement objects.
 *
 * @param db {import('mongodb').Db}
 * @returns {Promise<void>}
 */
module.exports = {
  async up(db) {
    const configs = db.collection('car-configs');
    const docs = await configs.find({}).toArray();
    const toPlacements = (decals) =>
      (Array.isArray(decals) ? decals : []).map((decal) =>
        typeof decal === 'number'
          ? {
              decalAssetId: decal,
              location: 0,
              radius: 0,
              angle: 0,
            }
          : decal,
      );

    if (docs.length > 0) {
      await configs.bulkWrite(
        docs.map((doc) => ({
          updateOne: {
            filter: { _id: doc._id },
            update: {
              $set: {
                carAssetId: doc.carAssetId ?? doc.assetId,
                eqpDecals: toPlacements(doc.eqpDecals),
                'defaultConfig.eqpDecals': toPlacements(
                  doc.defaultConfig?.eqpDecals,
                ),
              },
              $unset: { assetId: '' },
            },
          },
        })),
      );
    }

    const indexes = await configs.indexes();
    const oldIndex = indexes.find(
      (index) => index.name === 'userId_1_assetId_1_skinAssetId_1',
    );
    if (oldIndex) {
      await configs.dropIndex(oldIndex.name);
    }
    await configs.createIndex(
      { userId: 1, carAssetId: 1, skinAssetId: 1 },
      { unique: true },
    );
  },

  async down(db) {
    const configs = db.collection('car-configs');
    const docs = await configs.find({}).toArray();
    const toIds = (decals) =>
      (Array.isArray(decals) ? decals : [])
        .map((decal) =>
          typeof decal === 'number' ? decal : decal?.decalAssetId,
        )
        .filter((id) => typeof id === 'number');

    if (docs.length > 0) {
      await configs.bulkWrite(
        docs.map((doc) => ({
          updateOne: {
            filter: { _id: doc._id },
            update: {
              $set: {
                assetId: doc.carAssetId,
                eqpDecals: toIds(doc.eqpDecals),
                'defaultConfig.eqpDecals': toIds(
                  doc.defaultConfig?.eqpDecals,
                ),
              },
              $unset: { carAssetId: '' },
            },
          },
        })),
      );
    }

    await configs.dropIndex('userId_1_carAssetId_1_skinAssetId_1');
    await configs.createIndex(
      { userId: 1, assetId: 1, skinAssetId: 1 },
      { unique: true },
    );
  },
};
