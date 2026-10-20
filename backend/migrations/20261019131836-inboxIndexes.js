/**
 * Indexes for the in-game Inbox (P7.18), collection `inbox_messages`:
 * - unique { userId, dedupeKey }: the idempotent writer (one message per
 *   user + type + source event);
 * - { userId, _id desc }: newest-first list with an _id cursor;
 * - { userId, readAt }: unread count for the mail badge;
 * - TTL on expiresAt (0 s): 90-day messages go at expiresAt; receipts and
 *   Treasury Statements have expiresAt null and are kept (Notifications R19).
 * New collection: no backfill.
 */
const COLL = 'inbox_messages';

const INDEXES = [
  {
    keys: { userId: 1, dedupeKey: 1 },
    options: { name: 'userId_1_dedupeKey_1_unique', unique: true },
  },
  { keys: { userId: 1, _id: -1 }, options: { name: 'userId_1__id_-1' } },
  { keys: { userId: 1, readAt: 1 }, options: { name: 'userId_1_readAt_1' } },
  {
    keys: { expiresAt: 1 },
    options: { name: 'expiresAt_1_ttl', expireAfterSeconds: 0 },
  },
];

async function hasIndex(db, name) {
  const exists = await db.listCollections({ name: COLL }).hasNext();
  if (!exists) return false;
  const indexes = await db.collection(COLL).indexes();
  return indexes.some((idx) => idx.name === name);
}

module.exports = {
  async up(db) {
    for (const { keys, options } of INDEXES) {
      if (!(await hasIndex(db, options.name))) {
        await db.collection(COLL).createIndex(keys, options);
      }
    }
  },

  async down(db) {
    for (const { options } of INDEXES) {
      if (await hasIndex(db, options.name)) {
        await db.collection(COLL).dropIndex(options.name);
      }
    }
  },
};
