/**
 * M06 starter loadout (decision A4): adds the two hidden starter catalog rows.
 * - NFR-S01 "Starter Line" (name_frame 10) and TTL-S01 "Starter Captain"
 *   (player_title 46): Common, not for sale (no store row), metaData.hidden.
 * - Item ids are permanent; the numeric assetIds are fixed so every
 *   environment (and the Unity sprite lists) agree.
 * - New accounts get them at inventory creation (STARTER_ITEM_CODES); there is
 *   no back-fill for existing accounts.
 * - The starter sticker set has no STK-### ids yet (SX-084): nothing added.
 * The default-inventory cache is rebuilt on server start (onModuleInit).
 */
const ROWS = [
  {
    assetType: 'name_frame',
    assetId: 10,
    itemCode: 'NFR-S01',
    name: 'Starter Line',
    description:
      'Hidden starter frame, equipped on every new account. Not shown in the store.',
  },
  {
    assetType: 'player_title',
    assetId: 46,
    itemCode: 'TTL-S01',
    name: 'Starter Captain',
    description:
      'Hidden starter title, equipped on every new account. Not shown in the store.',
  },
];

module.exports = {
  async up(db) {
    const coll = db.collection('assetData');

    for (const row of ROWS) {
      const byCode = await coll.findOne({ 'metaData.itemCode': row.itemCode });
      if (byCode) continue;

      const taken = await coll.findOne({
        assetType: row.assetType,
        assetId: row.assetId,
      });
      if (taken) {
        throw new Error(
          `${row.assetType} ${row.assetId} is already used by "${taken.assetName?.en}"; ` +
            `${row.itemCode} needs that id. Resolve the catalog clash first.`,
        );
      }

      const now = new Date();
      await coll.insertOne({
        assetName: { en: row.name, ar: null },
        assetType: row.assetType,
        assetId: row.assetId,
        description: { en: row.description, ar: null },
        rarity: 'common',
        metaData: { itemCode: row.itemCode, hidden: true },
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
    }
  },

  async down(db) {
    await db.collection('assetData').deleteMany({
      'metaData.itemCode': { $in: ROWS.map((row) => row.itemCode) },
    });
  },
};
