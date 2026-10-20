/**
 * Indexes for server-owned matches (P1 T13), same as `match.schema.ts`:
 * - unique `fusionKey` while a match is current (same Fusion session ⇒ same match);
 * - participant request id (idempotent ticket retry);
 * - participant + mode + endedAt (anti-cheat outlier baseline, T15);
 * - participant + dayKey (repeat-opponent check, T15).
 * New collection: no backfill.
 */
const MATCHES = 'matches';

const INDEXES = [
  {
    keys: { fusionKey: 1 },
    options: {
      name: 'fusionKey_1_unique',
      unique: true,
      partialFilterExpression: { fusionKey: { $type: 'string' } },
    },
  },
  {
    keys: { 'participants.userId': 1, 'participants.requestId': 1 },
    options: { name: 'participants_userId_requestId' },
  },
  {
    keys: { 'participants.userId': 1, mode: 1, endedAt: -1 },
    options: { name: 'participants_userId_mode_endedAt' },
  },
  {
    keys: { 'participants.userId': 1, dayKey: 1 },
    options: { name: 'participants_userId_dayKey' },
  },
];

async function hasIndex(db, name) {
  const exists = await db.listCollections({ name: MATCHES }).hasNext();
  if (!exists) return false;
  const indexes = await db.collection(MATCHES).indexes();
  return indexes.some((idx) => idx.name === name);
}

module.exports = {
  async up(db) {
    for (const { keys, options } of INDEXES) {
      if (!(await hasIndex(db, options.name))) {
        await db.collection(MATCHES).createIndex(keys, options);
      }
    }
  },

  async down(db) {
    for (const { options } of INDEXES) {
      if (await hasIndex(db, options.name)) {
        await db.collection(MATCHES).dropIndex(options.name);
      }
    }
  },
};
