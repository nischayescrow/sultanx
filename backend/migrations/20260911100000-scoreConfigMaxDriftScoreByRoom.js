/**
 * Backfill inputCaps.maxDriftScoreByRoom on scoreConfigs.
 * Each room key defaults to the existing maxDriftScore (or 500000).
 *
 * @param db {import('mongodb').Db}
 * @returns {Promise<void>}
 */
module.exports = {
  async up(db) {
    const docs = await db
      .collection('scoreConfigs')
      .find({}, { projection: { _id: 1, 'inputCaps.maxDriftScore': 1 } })
      .toArray();

    const now = new Date();
    await Promise.all(
      docs.map((doc) => {
        const fallback =
          typeof doc?.inputCaps?.maxDriftScore === 'number'
            ? doc.inputCaps.maxDriftScore
            : 500000;
        return db.collection('scoreConfigs').updateOne(
          { _id: doc._id },
          {
            $set: {
              'inputCaps.maxDriftScoreByRoom': {
                online: fallback,
                customPublic: fallback,
                customPrivate: fallback,
                training: fallback,
              },
              updatedAt: now,
            },
          },
        );
      }),
    );
  },

  async down(db) {
    await db.collection('scoreConfigs').updateMany(
      {},
      {
        $unset: { 'inputCaps.maxDriftScoreByRoom': '' },
        $set: { updatedAt: new Date() },
      },
    );
  },
};
