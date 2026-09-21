/**
 * Ensure at most one ACTIVE (authType, authId) row, then add a partial unique
 * index. DISABLED/UNLINKED rows may keep the same authId (guest → social link
 * → new guest on same device).
 */
const INDEX_NAME = 'auth_provider_active_type_id_unique';
const ACTIVE = 0;

module.exports = {
  async up(db) {
    const coll = db.collection('userAuthProviders');

    const duplicateGroups = await coll
      .aggregate([
        { $match: { status: ACTIVE } },
        {
          $group: {
            _id: { authType: '$authType', authId: '$authId' },
            count: { $sum: 1 },
          },
        },
        { $match: { count: { $gt: 1 } } },
      ])
      .toArray();

    for (const group of duplicateGroups) {
      const { authType, authId } = group._id;
      const docs = await coll
        .find({ authType, authId, status: ACTIVE })
        .sort({ createdAt: 1, _id: 1 })
        .toArray();

      // Keep the oldest ACTIVE row; disable the rest.
      const staleIds = docs.slice(1).map((doc) => doc._id);
      if (staleIds.length) {
        await coll.updateMany(
          { _id: { $in: staleIds } },
          { $set: { status: 1 } }, // AuthProviderStatus.DISABLED
        );
      }
    }

    const indexes = await coll.indexes();
    const hasIndex = indexes.some((idx) => idx.name === INDEX_NAME);
    if (!hasIndex) {
      await coll.createIndex(
        { authType: 1, authId: 1 },
        {
          unique: true,
          partialFilterExpression: { status: ACTIVE },
          name: INDEX_NAME,
        },
      );
    }
  },

  async down(db) {
    const coll = db.collection('userAuthProviders');
    await coll.dropIndex(INDEX_NAME).catch((error) => {
      if (error?.codeName !== 'IndexNotFound') throw error;
    });
  },
};
