/**
 * Indexes for the G01 match core (server settlement, bots, Training):
 * - matches { status, endedAt }: the settlement recovery sweep (ended
 *   matches, or `scoring` claims older than 2 min);
 * - matches { participants.playSessionId, mode, endedAt }: the session win
 *   streak (MO-02, Rank Algorithm F#7) reads the player's last settled match
 *   of the session;
 * - bot_accounts unique { userId } + { active, leasedUntil }: the permanent
 *   bot pool (P1 T16) and its lease query;
 * - training_bests unique { userId }: the all-time best Training drift
 *   (TR-06).
 * New fields (`participants.settlement`, `bots`, `cuts`, `scoringAt`,
 * `settledAt`) default to null/empty, so existing matches need no backfill.
 */
const INDEXES = [
  {
    coll: 'matches',
    keys: { status: 1, endedAt: 1 },
    options: { name: 'status_1_endedAt_1' },
  },
  {
    coll: 'matches',
    keys: { 'participants.playSessionId': 1, mode: 1, endedAt: -1 },
    options: { name: 'participants_playSessionId_mode_endedAt' },
  },
  {
    coll: 'bot_accounts',
    keys: { userId: 1 },
    options: { name: 'userId_1_unique', unique: true },
  },
  {
    coll: 'bot_accounts',
    keys: { active: 1, leasedUntil: 1 },
    options: { name: 'active_1_leasedUntil_1' },
  },
  {
    coll: 'training_bests',
    keys: { userId: 1 },
    options: { name: 'userId_1_unique', unique: true },
  },
];

async function hasIndex(db, coll, name) {
  const exists = await db.listCollections({ name: coll }).hasNext();
  if (!exists) return false;
  const indexes = await db.collection(coll).indexes();
  return indexes.some((idx) => idx.name === name);
}

module.exports = {
  async up(db) {
    for (const { coll, keys, options } of INDEXES) {
      if (!(await hasIndex(db, coll, options.name))) {
        await db.collection(coll).createIndex(keys, options);
      }
    }
  },

  async down(db) {
    for (const { coll, options } of INDEXES) {
      if (await hasIndex(db, coll, options.name)) {
        await db.collection(coll).dropIndex(options.name);
      }
    }
  },
};
