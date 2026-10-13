/**
 * Backfill user wallet fields totalRc / totalRg (default 0) for existing docs.
 * Idempotent: only sets fields that are missing.
 *
 * @param db {import('mongodb').Db}
 * @returns {Promise<void>}
 */
module.exports = {
  async up(db) {
    await db.collection('users').updateMany(
      {
        $or: [
          { totalRc: { $exists: false } },
          { totalRg: { $exists: false } },
        ],
      },
      {
        $set: {
          totalRc: 0,
          totalRg: 0,
        },
      },
    );
  },

  async down(db) {
    await db.collection('users').updateMany(
      {},
      {
        $unset: {
          totalRc: '',
          totalRg: '',
        },
      },
    );
  },
};
