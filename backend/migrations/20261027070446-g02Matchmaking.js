/**
 * Indexes for the G02 Auto Room queue (`matchmaking_queue`):
 * - unique { userId }: one queue row per player (queuing again restarts the
 *   search);
 * - { mode, state, queuedAt }: the matcher reads a mode's searching rows,
 *   longest wait first;
 * - { matchId } (partial): rows of a queue-formed match (re-queue on a
 *   pre-start leave);
 * - TTL { expireAt }: abandoned rows go 1 h after the last poll.
 * New fields elsewhere (`matches.queue`, `lobby.modes.*.opens_at`) default
 * to null, so existing documents and config versions need no backfill.
 */
const COLL = 'matchmaking_queue';
const INDEXES = [
  { keys: { userId: 1 }, options: { name: 'userId_1_unique', unique: true } },
  {
    keys: { mode: 1, state: 1, queuedAt: 1 },
    options: { name: 'mode_1_state_1_queuedAt_1' },
  },
  {
    keys: { matchId: 1 },
    options: {
      name: 'matchId_1',
      partialFilterExpression: { matchId: { $type: 'objectId' } },
    },
  },
  {
    keys: { expireAt: 1 },
    options: { name: 'expireAt_ttl', expireAfterSeconds: 0 },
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
