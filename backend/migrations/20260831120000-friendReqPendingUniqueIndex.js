/**
 * Dedupe concurrent PENDING friend requests (same sender→receiver) then add
 * a partial unique index so races cannot create duplicate pending rows.
 */
const INDEX_NAME = 'friend_req_pending_sender_receiver_unique';
const PENDING = 0;

module.exports = {
  async up(db) {
    const coll = db.collection('friend-req');

    const duplicateGroups = await coll
      .aggregate([
        { $match: { status: PENDING } },
        {
          $group: {
            _id: { senderId: '$senderId', receiverId: '$receiverId' },
            count: { $sum: 1 },
          },
        },
        { $match: { count: { $gt: 1 } } },
      ])
      .toArray();

    for (const group of duplicateGroups) {
      const { senderId, receiverId } = group._id;
      const docs = await coll
        .find({ senderId, receiverId, status: PENDING })
        .sort({ createdAt: 1, _id: 1 })
        .toArray();

      const staleIds = docs.slice(1).map((doc) => doc._id);
      if (staleIds.length) {
        await coll.deleteMany({ _id: { $in: staleIds } });
      }
    }

    const indexes = await coll.indexes();
    const hasIndex = indexes.some((idx) => idx.name === INDEX_NAME);
    if (!hasIndex) {
      await coll.createIndex(
        { senderId: 1, receiverId: 1 },
        {
          unique: true,
          partialFilterExpression: { status: PENDING },
          name: INDEX_NAME,
        },
      );
    }
  },

  async down(db) {
    const coll = db.collection('friend-req');
    await coll.dropIndex(INDEX_NAME).catch((error) => {
      if (error?.codeName !== 'IndexNotFound') throw error;
    });
  },
};
