/**
 * M23 · Battle Pass (Battle Pass S1; Module_Plan § M23).
 *
 * - `battle_passes` config key: when the key has no version yet, version 1
 *   is inserted active from src/modules/battle-pass/data/battle-passes.seed.json
 *   (built from the drive GDD: S1 test pass Dec 2026, BP1 Jan 2027, BP2 Feb
 *   2027; 50 tiers x 100 BPXP; Premium 1,200 RG; catch-up 60 / 275 / 500 RG,
 *   rest 50 per tier capped at 2,500; 7-day grace). An existing key (seeded
 *   by the API on boot, or edited by Live Ops) is left alone.
 * - `battle_pass_states`: unique `userId + passId`, and `passId`.
 *
 * `up` can run twice (a second run changes nothing). `down` deletes only the
 * config version it inserted and drops the indexes (state rows stay).
 * Restart the API afterwards (or wait 5 minutes) so the Redis copy
 * `config:active:battle_passes` is refreshed.
 */
const seed = require('../src/modules/battle-pass/data/battle-passes.seed.json');

const CONFIG = 'config_entries';
const KEY = 'battle_passes';
const TAG = 'm23';

const INDEXES = [
  [
    'battle_pass_states',
    { userId: 1, passId: 1 },
    { unique: true, name: 'userId_1_passId_1' },
  ],
  ['battle_pass_states', { passId: 1 }, { name: 'passId_1' }],
];

module.exports = {
  async up(db) {
    const config = db.collection(CONFIG);
    const existing = await config.findOne({ key: KEY });
    if (!existing) {
      const now = new Date();
      await config.insertOne({
        key: KEY,
        version: 1,
        status: 'active',
        payload: seed,
        createdBy: null,
        activatedBy: null,
        activatedAt: now,
        retiredAt: null,
        reason: 'M23: Battle Passes S1 / BP1 / BP2 from the GDD (Battle Pass S1)',
        approvedBy: null,
        approvedAt: null,
        approvalReason: null,
        migration: TAG,
        previousVersion: null,
        createdAt: now,
        updatedAt: now,
      });
    }

    for (const [collection, keys, options] of INDEXES) {
      await db.collection(collection).createIndex(keys, options);
    }
  },

  async down(db) {
    await db.collection(CONFIG).deleteOne({ key: KEY, migration: TAG });
    for (const [collection, , options] of INDEXES) {
      await db
        .collection(collection)
        .dropIndex(options.name)
        .catch(() => undefined);
    }
  },
};
