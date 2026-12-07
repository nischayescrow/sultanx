/**
 * Indexes for match telemetry batches (P1 T14), same as `match-telemetry.schema.ts`:
 * - unique { matchId, slot, seq } (one batch per seq; duplicate detection);
 * - TTL on expireAt (30 days; held matches clear expireAt and are kept).
 * New collection: no backfill.
 */
const TELEMETRY = 'match_telemetry';

const INDEXES = [
  {
    keys: { matchId: 1, slot: 1, seq: 1 },
    options: { name: 'matchId_1_slot_1_seq_1_unique', unique: true },
  },
  {
    keys: { expireAt: 1 },
    options: { name: 'expireAt_1_ttl', expireAfterSeconds: 0 },
  },
];

async function hasIndex(db, name) {
  const exists = await db.listCollections({ name: TELEMETRY }).hasNext();
  if (!exists) return false;
  const indexes = await db.collection(TELEMETRY).indexes();
  return indexes.some((idx) => idx.name === name);
}

module.exports = {
  async up(db) {
    for (const { keys, options } of INDEXES) {
      if (!(await hasIndex(db, options.name))) {
        await db.collection(TELEMETRY).createIndex(keys, options);
      }
    }
  },

  async down(db) {
    for (const { options } of INDEXES) {
      if (await hasIndex(db, options.name)) {
        await db.collection(TELEMETRY).dropIndex(options.name);
      }
    }
  },
};
