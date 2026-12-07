/**
 * Index for the Lobby popup impressions (M05):
 * - lobby_popup_states unique { userId, popupId }: one cooldown/cap row per
 *   Captain per popup; the impression upsert relies on it.
 * The `popups` config key needs no migration: the server seeds v1 (no items)
 * on start. New collection: no backfill.
 */
const INDEXES = [
  {
    coll: 'lobby_popup_states',
    keys: { userId: 1, popupId: 1 },
    options: { name: 'userId_1_popupId_1_unique', unique: true },
  },
];

async function hasIndex(db, coll, name) {
  const exists = await db.listCollections({ name: coll }).hasNext();
  if (!exists) return false;
  const indexes = await db.collection(coll).indexes();
  return indexes.some((idx) => idx.name === name);
}

module.exports = {
  async up(db) {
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
  },
};
