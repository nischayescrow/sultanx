/**
 * Indexes for G04 Drift Club rooms:
 * - matches { fusionSession, mode, startedAt }: the records of one Fusion
 *   room (Micro Challenge entrants, the room clock on rollover);
 * - club_slots unique { room, slot }: one decision / result per challenge
 *   slot (first writer wins);
 * - club_slots { room, entrants, endsAt }: the challenges a Captain played in
 *   a room visit (PST-12 summary).
 * New fields (`matches.club`) default to null, so existing matches need no
 * backfill.
 */
const INDEXES = [
  {
    coll: 'matches',
    keys: { fusionSession: 1, mode: 1, startedAt: 1 },
    options: { name: 'fusionSession_1_mode_1_startedAt_1' },
  },
  {
    coll: 'club_slots',
    keys: { room: 1, slot: 1 },
    options: { name: 'room_1_slot_1_unique', unique: true },
  },
  {
    coll: 'club_slots',
    keys: { room: 1, entrants: 1, endsAt: 1 },
    options: { name: 'room_1_entrants_1_endsAt_1' },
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
