/**
 * Adds RankXP evidence fields to match-player-data (defaults for old rows).
 *
 * @param db {import('mongodb').Db}
 * @returns {Promise<void>}
 */
module.exports = {
  async up(db) {
    const col = db.collection('match-player-data');
    await col.updateMany(
      {
        $or: [
          { highestSingleDriftScore: { $exists: false } },
          { reachedFinal3: { $exists: false } },
        ],
      },
      {
        $set: {
          highestSingleDriftScore: 0,
          reachedFinal3: false,
        },
      },
    );
  },

  async down(db) {
    const col = db.collection('match-player-data');
    await col.updateMany(
      {},
      {
        $unset: {
          highestSingleDriftScore: '',
          reachedFinal3: '',
        },
      },
    );
  },
};
