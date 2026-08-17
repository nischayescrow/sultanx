/**
 * Removes badge inventory fields and badge catalog/gameData rows.
 *
 * - Unsets `eqpBadges` / `ownBadges` on `player-inventory`
 * - Deletes `gameData` (and `store` rows) that reference badge `assetData`
 * - Deletes `assetData` docs with `assetType: "badge"`
 *
 * @param db {import('mongodb').Db}
 * @returns {Promise<void>}
 */
module.exports = {
  async up(db) {
    const inventories = db.collection('player-inventory');
    const assetData = db.collection('assetData');
    const gameData = db.collection('gameData');
    const store = db.collection('store');

    const inventoryResult = await inventories.updateMany(
      {
        $or: [
          { eqpBadges: { $exists: true } },
          { ownBadges: { $exists: true } },
        ],
      },
      {
        $unset: {
          eqpBadges: '',
          ownBadges: '',
        },
      },
    );

    const badgeAssets = await assetData
      .find({ assetType: 'badge' }, { projection: { _id: 1 } })
      .toArray();
    const badgeAssetIds = badgeAssets.map((doc) => doc._id);

    let gameDataDeleted = 0;
    let storeDeleted = 0;
    let assetDataDeleted = 0;

    if (badgeAssetIds.length > 0) {
      const badgeGameData = await gameData
        .find(
          {
            $or: [
              { assetRefId: { $in: badgeAssetIds } },
              { 'comboItems.assetRefId': { $in: badgeAssetIds } },
            ],
          },
          { projection: { _id: 1 } },
        )
        .toArray();
      const badgeGameDataIds = badgeGameData.map((doc) => doc._id);

      if (badgeGameDataIds.length > 0) {
        const storeResult = await store.deleteMany({
          gameDataId: { $in: badgeGameDataIds },
        });
        storeDeleted = storeResult.deletedCount ?? 0;

        const gameDataResult = await gameData.deleteMany({
          _id: { $in: badgeGameDataIds },
        });
        gameDataDeleted = gameDataResult.deletedCount ?? 0;
      }

      const assetResult = await assetData.deleteMany({
        _id: { $in: badgeAssetIds },
      });
      assetDataDeleted = assetResult.deletedCount ?? 0;
    }

    console.log(
      JSON.stringify({
        migration: '20260814123000-removeBadgeInventoryAndCatalog',
        inventoriesMatched: inventoryResult.matchedCount,
        inventoriesModified: inventoryResult.modifiedCount,
        badgeAssetIds: badgeAssetIds.length,
        gameDataDeleted,
        storeDeleted,
        assetDataDeleted,
      }),
    );
  },

  async down() {
    // Badge removal is intentional and not restored automatically.
  },
};
