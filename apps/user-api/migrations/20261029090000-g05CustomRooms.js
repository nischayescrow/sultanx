/**
 * Indexes for the G05 Custom Rooms (`custom_rooms`):
 * - unique { activeCode } (partial: string): a 4-digit Room ID is unique per
 *   active room and free again once the room closes (Room System R7);
 * - unique { activeMembers } (partial: non-empty): a Captain is in one active
 *   room at a time (R11);
 * - { mode, state, createdAt }: the room list per mode, newest first (R12–R14);
 * - { invites.id } (partial): invite accept / decline.
 * New collection; nothing to backfill. Ticket fields are unchanged
 * (`room_kind: custom`, `room_code`).
 */
const COLL = 'custom_rooms';
const INDEXES = [
  {
    keys: { activeCode: 1 },
    options: {
      name: 'activeCode_1_unique',
      unique: true,
      partialFilterExpression: { activeCode: { $type: 'string' } },
    },
  },
  {
    keys: { activeMembers: 1 },
    options: {
      name: 'activeMembers_1_unique',
      unique: true,
      partialFilterExpression: { 'activeMembers.0': { $exists: true } },
    },
  },
  {
    keys: { mode: 1, state: 1, createdAt: -1 },
    options: { name: 'mode_1_state_1_createdAt_-1' },
  },
  {
    keys: { 'invites.id': 1 },
    options: {
      name: 'invites_id_1',
      partialFilterExpression: { 'invites.0': { $exists: true } },
    },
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
