/**
 * Remove legacy metaData.defaultSkinAssetId from assetData.
 * Theme configs require an explicit skinAssetId; car_model no longer declares a default skin.
 *
 * @param db {import('mongodb').Db}
 * @returns {Promise<void>}
 */
module.exports = {
  async up(db) {
    await db.collection('assetData').updateMany(
      { 'metaData.defaultSkinAssetId': { $exists: true } },
      { $unset: { 'metaData.defaultSkinAssetId': '' } },
    );
  },

  async down() {
    // Irreversible: default skins were catalog-specific and are not restored.
  },
};
