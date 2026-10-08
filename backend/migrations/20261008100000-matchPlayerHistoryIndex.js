/**
 * History reads filter userId + roomType + settled, then sort createdAt desc.
 * Create that index and drop the older { userId, roomType } index.
 */
const COLLECTION = 'match-player-data';
const NEW_INDEX = 'match_player_user_room_settled_createdAt';
const OLD_INDEX = 'userId_1_roomType_1';

module.exports = {
  async up(db) {
    const coll = db.collection(COLLECTION);
    const indexes = await coll.indexes();

    if (!indexes.some((idx) => idx.name === NEW_INDEX)) {
      await coll.createIndex(
        { userId: 1, roomType: 1, settled: 1, createdAt: -1 },
        { name: NEW_INDEX },
      );
    }

    if (indexes.some((idx) => idx.name === OLD_INDEX)) {
      await coll.dropIndex(OLD_INDEX);
    }
  },

  async down(db) {
    const coll = db.collection(COLLECTION);
    const indexes = await coll.indexes();

    if (!indexes.some((idx) => idx.name === OLD_INDEX)) {
      await coll.createIndex(
        { userId: 1, roomType: 1 },
        { name: OLD_INDEX },
      );
    }

    await coll.dropIndex(NEW_INDEX).catch((error) => {
      if (error?.codeName !== 'IndexNotFound') throw error;
    });
  },
};
