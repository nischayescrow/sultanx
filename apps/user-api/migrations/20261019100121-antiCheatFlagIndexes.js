/**
 * Indexes for anti-cheat flags (P1 T15), same as `anti-cheat-flag.schema.ts`:
 * - unique { matchId, slot } (one row per flagged participant; re-validation updates it);
 * - { status, level, createdAt } for the admin review queue (T36);
 * - { userId, createdAt } for a player's history.
 * New collection, no TTL (flags are kept): no backfill.
 */
const FLAGS = 'anti_cheat_flags';

const INDEXES = [
  {
    keys: { matchId: 1, slot: 1 },
    options: { name: 'matchId_1_slot_1_unique', unique: true },
  },
  {
    keys: { status: 1, level: 1, createdAt: -1 },
    options: { name: 'status_1_level_1_createdAt_-1' },
  },
  {
    keys: { userId: 1, createdAt: -1 },
    options: { name: 'userId_1_createdAt_-1' },
  },
];

async function hasIndex(db, name) {
  const exists = await db.listCollections({ name: FLAGS }).hasNext();
  if (!exists) return false;
  const indexes = await db.collection(FLAGS).indexes();
  return indexes.some((idx) => idx.name === name);
}

module.exports = {
  async up(db) {
    for (const { keys, options } of INDEXES) {
      if (!(await hasIndex(db, options.name))) {
        await db.collection(FLAGS).createIndex(keys, options);
      }
    }
  },

  async down(db) {
    for (const { options } of INDEXES) {
      if (await hasIndex(db, options.name)) {
        await db.collection(FLAGS).dropIndex(options.name);
      }
    }
  },
};
