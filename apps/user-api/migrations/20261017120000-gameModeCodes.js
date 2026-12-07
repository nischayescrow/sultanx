/**
 * Backfill canonical `gameModes.code` from the legacy `identity` (Handoff D8)
 * and add a unique index on `code` for documents that have one.
 * Unknown identities are left without a code.
 */
const COLLECTION = 'gameModes';
const INDEX = 'code_1_unique';
const IDENTITY_TO_CODE = {
  DriftDual: 'drift_duel',
  Eliminate: 'elimination',
  FreeToPlay: 'drift_club',
  Training: 'training',
};

module.exports = {
  async up(db) {
    const coll = db.collection(COLLECTION);

    for (const [identity, code] of Object.entries(IDENTITY_TO_CODE)) {
      await coll.updateMany(
        { identity, code: { $exists: false } },
        { $set: { code } },
      );
    }

    const indexes = await coll.indexes();
    if (!indexes.some((idx) => idx.name === INDEX)) {
      await coll.createIndex(
        { code: 1 },
        {
          name: INDEX,
          unique: true,
          partialFilterExpression: { code: { $type: 'string' } },
        },
      );
    }
  },

  async down(db) {
    const coll = db.collection(COLLECTION);

    await coll.dropIndex(INDEX).catch((error) => {
      if (error?.codeName !== 'IndexNotFound') throw error;
    });

    for (const [identity, code] of Object.entries(IDENTITY_TO_CODE)) {
      await coll.updateMany({ identity, code }, { $unset: { code: '' } });
    }
  },
};
