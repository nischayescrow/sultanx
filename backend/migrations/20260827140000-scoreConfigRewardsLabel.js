/**
 * Add/rename scoreboard labels.reward_title (REWARDS screen title).
 * Migrates legacy labels.rewards → labels.reward_title when present.
 *
 * @param db {import('mongodb').Db}
 * @returns {Promise<void>}
 */
module.exports = {
  async up(db) {
    const col = db.collection('scoreConfigs');
    const defaultTitle = { en: 'REWARDS', ar: 'المكافآت' };

    // Rename legacy field if it exists without reward_title
    const withLegacy = await col
      .find({
        'labels.rewards': { $exists: true },
        'labels.reward_title': { $exists: false },
      })
      .toArray();

    for (const doc of withLegacy) {
      await col.updateOne(
        { _id: doc._id },
        {
          $set: {
            'labels.reward_title': doc.labels.rewards ?? defaultTitle,
            updatedAt: new Date(),
          },
          $unset: { 'labels.rewards': '' },
        },
      );
    }

    // Drop leftover legacy key when reward_title already set
    await col.updateMany(
      { 'labels.rewards': { $exists: true } },
      { $unset: { 'labels.rewards': '' }, $set: { updatedAt: new Date() } },
    );

    // Backfill missing reward_title
    await col.updateMany(
      {
        $or: [
          { 'labels.reward_title': { $exists: false } },
          { 'labels.reward_title': null },
        ],
      },
      {
        $set: {
          'labels.reward_title': defaultTitle,
          updatedAt: new Date(),
        },
      },
    );
  },

  async down(db) {
    const col = db.collection('scoreConfigs');
    const withTitle = await col
      .find({ 'labels.reward_title': { $exists: true } })
      .toArray();

    for (const doc of withTitle) {
      await col.updateOne(
        { _id: doc._id },
        {
          $set: {
            'labels.rewards': doc.labels.reward_title,
            updatedAt: new Date(),
          },
          $unset: { 'labels.reward_title': '' },
        },
      );
    }
  },
};
