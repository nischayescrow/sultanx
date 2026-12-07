/**
 * M20 round 2 · "Remind me" (Ashish Q15): reminders move from the auction
 * document (`plate_auctions.reminders`, an id list with no push) to their own
 * collection `plate_reminders` (one row per Captain and target, one push when
 * the target opens).
 *
 * - Indexes for `plate_reminders` and the Drop Day feed index on `plates`
 *   (`dropId_1_acquiredAt_-1`) are created (idempotent).
 * - Every Captain in `reminders` of a still-scheduled auction gets a
 *   `plate_reminders` row (target `auction`, opensAt = startsAt, unsent).
 * - The `reminders` field is removed from every auction.
 *
 * `up` can run twice (a second run finds nothing to move). `down` puts the
 * unsent auction reminders back on their scheduled auctions; it keeps the
 * `plate_reminders` collection and indexes.
 */
const TAG = 'm20PlateReminders';

const INDEXES = [
  ['plate_reminders', { userId: 1, target: 1, targetId: 1 }, { unique: true }],
  ['plate_reminders', { target: 1, sentAt: 1, opensAt: 1 }, {}],
  ['plates', { dropId: 1, acquiredAt: -1 }, {}],
];

module.exports = {
  async up(db) {
    for (const [collection, keys, options] of INDEXES) {
      await db.collection(collection).createIndex(keys, options);
    }
    const auctions = db.collection('plate_auctions');
    const reminders = db.collection('plate_reminders');
    const now = new Date();
    const rows = await auctions
      .find(
        { status: 'scheduled', 'reminders.0': { $exists: true } },
        { projection: { _id: 1, startsAt: 1, reminders: 1 } },
      )
      .toArray();
    let moved = 0;
    for (const a of rows) {
      for (const userId of a.reminders) {
        const res = await reminders.updateOne(
          { userId, target: 'auction', targetId: a._id },
          {
            $setOnInsert: {
              opensAt: a.startsAt,
              sentAt: null,
              createdAt: now,
              updatedAt: now,
            },
          },
          { upsert: true },
        );
        moved += res.upsertedCount;
      }
    }
    const cleared = await auctions.updateMany(
      { reminders: { $exists: true } },
      { $unset: { reminders: '' } },
    );
    console.log(
      `${TAG}: moved ${moved} reminder(s), cleared ${cleared.modifiedCount} auction(s)`,
    );
  },

  async down(db) {
    const rows = await db
      .collection('plate_reminders')
      .find({ target: 'auction', sentAt: null })
      .toArray();
    const auctions = db.collection('plate_auctions');
    for (const r of rows) {
      await auctions.updateOne(
        { _id: r.targetId, status: 'scheduled' },
        { $addToSet: { reminders: r.userId } },
      );
    }
  },
};
