/**
 * M12 account data (Legal Rules 2-3): match_telemetry { userId } so one
 * Captain's batches are found without a collection scan. Migration only: the
 * schema does not declare it, so boot never builds it on a large collection.
 */
const COLL = 'match_telemetry';
const NAME = 'userId_1';

async function hasIndex(db, coll, name) {
  const exists = await db.listCollections({ name: coll }).hasNext();
  if (!exists) return false;
  const indexes = await db.collection(coll).indexes();
  return indexes.some((idx) => idx.name === name);
}

module.exports = {
  async up(db) {
    if (!(await hasIndex(db, COLL, NAME))) {
      await db.collection(COLL).createIndex({ userId: 1 }, { name: NAME });
    }
  },

  async down(db) {
    if (await hasIndex(db, COLL, NAME)) {
      await db.collection(COLL).dropIndex(NAME);
    }
  },
};
