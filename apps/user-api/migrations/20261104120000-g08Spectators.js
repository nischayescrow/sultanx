/**
 * G08 Custom Room spectators (Replay & Spectator #6–10): `custom_rooms` gets
 * `spectators[]` ({ userId, joinedAt, seenAt }); rooms made before G08 have
 * none (the code reads a missing field as []), so nothing to backfill.
 * Index: { spectators.userId } (partial: non-empty), to find the room a
 * Captain is watching (one room at a time).
 */
const COLL = 'custom_rooms';
const NAME = 'spectators_userId_1';

async function hasIndex(db) {
  const exists = await db.listCollections({ name: COLL }).hasNext();
  if (!exists) return false;
  const indexes = await db.collection(COLL).indexes();
  return indexes.some((idx) => idx.name === NAME);
}

module.exports = {
  async up(db) {
    if (!(await hasIndex(db))) {
      await db.collection(COLL).createIndex(
        { 'spectators.userId': 1 },
        {
          name: NAME,
          partialFilterExpression: { 'spectators.0': { $exists: true } },
        },
      );
    }
  },

  async down(db) {
    if (await hasIndex(db)) {
      await db.collection(COLL).dropIndex(NAME);
    }
  },
};
