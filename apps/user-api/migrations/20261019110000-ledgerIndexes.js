/**
 * Indexes for the unified ledger (P1 T11):
 * - wallet_transactions { userId, currency, _id desc } for GET /wallet/ledger;
 * - daily_counters unique { key, userId, dayKey } (daily caps, compare-and-set)
 *   and a 40-day TTL on createdAt (counters only matter for their own day;
 *   the ledger keeps the history).
 * Existing ledger rows need no backfill: the new fields are optional.
 */
const LEDGER = 'wallet_transactions';
const COUNTERS = 'daily_counters';

const INDEXES = [
  {
    coll: LEDGER,
    keys: { userId: 1, currency: 1, _id: -1 },
    options: { name: 'userId_1_currency_1__id_-1' },
  },
  {
    coll: COUNTERS,
    keys: { key: 1, userId: 1, dayKey: 1 },
    options: { name: 'key_1_userId_1_dayKey_1_unique', unique: true },
  },
  {
    coll: COUNTERS,
    keys: { createdAt: 1 },
    options: { name: 'createdAt_1_ttl', expireAfterSeconds: 60 * 60 * 24 * 40 },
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
