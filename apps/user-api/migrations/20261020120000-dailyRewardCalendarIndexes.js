/**
 * Indexes for the Daily Reward calendar (P5.7, T27) and LXP boosts (P5.2.5):
 * - daily_reward_claims unique { userId, dayKey }: one claim per player per
 *   Asia/Riyadh day; a repeat returns the same row;
 * - daily_reward_claims { item.status } (sparse): the P6.1 catalog backfill
 *   finds cosmetics still waiting for a catalog row;
 * - lxp_boosts unique { sourceRef }: one boost per claim;
 * - lxp_boosts { userId, endsAt desc }: the active-boost lookup.
 * New collections: no backfill.
 */
const INDEXES = [
  {
    coll: 'daily_reward_claims',
    keys: { userId: 1, dayKey: 1 },
    options: { name: 'userId_1_dayKey_1_unique', unique: true },
  },
  {
    coll: 'daily_reward_claims',
    keys: { 'item.status': 1 },
    options: { name: 'item.status_1', sparse: true },
  },
  {
    coll: 'lxp_boosts',
    keys: { sourceRef: 1 },
    options: { name: 'sourceRef_1_unique', unique: true },
  },
  {
    coll: 'lxp_boosts',
    keys: { userId: 1, endsAt: -1 },
    options: { name: 'userId_1_endsAt_-1' },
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
