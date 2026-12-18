/**
 * BF70 · TC-304 / 303 (Categories #3; Garage System › Equip Slots; user
 * 2026-12-17): owning a photo pack means owning its photos. Purchases and
 * rewards before BF70 added only the pack itself (PHO-001 Desert, PHO-002
 * Racing, PHO-003 Royal), which has no picture, so nothing showed.
 *
 * 1. Every owner of a pack gets its photos (catalog `photos`), with the source
 *    and the date of the pack's own row. A photo already owned stays as it is.
 * 2. An equipped pack becomes its first photo.
 *
 * No RC or RG moves, nothing is taken away. `up` can run again (a second run
 * changes nothing). Run it once more when the two missing Royal Pack photos
 * are in the catalog: owners get them then (`migrate:down` + `migrate:up`, or
 * a copy with a new date). `down` removes the photos `up` added and puts the
 * pack back where its first photo is still equipped.
 *
 * Afterwards drop the cached inventories:
 * node --env-file=.env scripts/bf35-starter-photo-frame-clear-cache.mjs --yes
 */
const catalog = require('../src/modules/catalog/data/catalog.items.json');

const TAG = 'bf70';
const INV = 'player-inventory';
const PACKS = catalog.items.filter(
  (i) => i.type === 'photo' && (i.photos || []).length,
);

module.exports = {
  async up(db) {
    const inv = db.collection(INV);
    const now = new Date();
    for (const pack of PACKS) {
      const owners = inv.find(
        { 'ownAvatars.assetId': pack.assetId },
        { projection: { ownAvatars: 1 } },
      );
      for await (const doc of owners) {
        const row = doc.ownAvatars.find((r) => r.assetId === pack.assetId);
        for (const assetId of pack.photos) {
          await inv.updateOne(
            { _id: doc._id, 'ownAvatars.assetId': { $ne: assetId } },
            {
              $push: {
                ownAvatars: {
                  assetId,
                  isNew: true,
                  source: row.source || 'store',
                  acquiredAt: row.acquiredAt || now,
                  [TAG]: true,
                },
              },
              $set: { updatedAt: now },
            },
          );
        }
      }
      await inv.updateMany(
        { eqpAvatar: pack.assetId },
        {
          $set: {
            eqpAvatar: pack.photos[0],
            [`${TAG}.pack`]: pack.assetId,
            updatedAt: now,
          },
        },
      );
    }
  },

  async down(db) {
    const inv = db.collection(INV);
    for (const pack of PACKS) {
      await inv.updateMany(
        { [`${TAG}.pack`]: pack.assetId, eqpAvatar: pack.photos[0] },
        { $set: { eqpAvatar: pack.assetId } },
      );
    }
    await inv.updateMany(
      { 'ownAvatars.bf70': true },
      { $pull: { ownAvatars: { [TAG]: true } } },
    );
    await inv.updateMany(
      { [TAG]: { $exists: true } },
      { $unset: { [TAG]: '' } },
    );
  },
};
