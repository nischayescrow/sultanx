/**
 * MF5 · Reward config: achievements, rank RC + season trail, mission RC
 * (Achievements R2, Rank Rewards R1–R4, Mission Machine R14; GDD accepted
 * 2026-10-24).
 * - `economy`: a new active version that adds `ach_tier_rc` 100,
 *   `rank_promotion_rc` 200 and `mission_rc_table` (daily 15/20/35, weekly
 *   35/55/80), keeping every stored value. Skipped when the active version
 *   already has them. (The API reads older versions with these defaults
 *   filled, so the key keeps working before this runs.)
 * - `reward_grants`: unique `grantKey` (one payout per player and reason),
 *   `userId + kind`, and `item.status + item.itemCode` for the M15 catalog
 *   backfill of `pending_catalog` items.
 * - `reward_season_runs`: unique `seasonId` (one season-end trail run per
 *   season).
 * `ach_defs` and `season_trails` are new keys; the API seeds their registry
 * defaults on boot.
 *
 * `up` can run twice. `down` deletes the economy version it added,
 * re-activates the one it retired and drops the indexes (the collections and
 * any grant rows stay). Restart the API afterwards (or wait 5 minutes) so the
 * Redis copy `config:active:economy` is refreshed.
 */
const CONFIG = 'config_entries';
const TAG = 'mf5';

const MF5_ECONOMY = {
  ach_tier_rc: 100,
  rank_promotion_rc: 200,
  mission_rc_table: {
    daily: { easy: 15, medium: 20, hard: 35 },
    weekly: { easy: 35, medium: 55, hard: 80 },
  },
};

const INDEXES = [
  ['reward_grants', { grantKey: 1 }, { unique: true, name: 'grantKey_1_unique' }],
  ['reward_grants', { userId: 1, kind: 1 }, { name: 'userId_1_kind_1' }],
  [
    'reward_grants',
    { 'item.status': 1, 'item.itemCode': 1 },
    { name: 'item.status_1_item.itemCode_1' },
  ],
  [
    'reward_season_runs',
    { seasonId: 1 },
    { unique: true, name: 'seasonId_1_unique' },
  ],
];

module.exports = {
  async up(db) {
    const config = db.collection(CONFIG);
    const active = await config.findOne({ key: 'economy', status: 'active' });
    const old = active?.payload ?? null;
    const missing = old
      ? Object.keys(MF5_ECONOMY).filter((k) => old[k] === undefined)
      : [];

    if (old && missing.length > 0) {
      const next = { ...old };
      for (const k of missing) next[k] = MF5_ECONOMY[k];
      const [latest] = await config
        .find({ key: 'economy' })
        .sort({ version: -1 })
        .limit(1)
        .toArray();
      const version = latest.version + 1;
      const now = new Date();
      await config.insertOne({
        key: 'economy',
        version,
        status: 'draft',
        payload: next,
        createdBy: null,
        activatedBy: null,
        activatedAt: null,
        retiredAt: null,
        reason:
          'MF5: achievement tier RC 100, rank promotion RC 200, mission RC table (GDD 2026-10-24)',
        approvedBy: null,
        approvedAt: null,
        approvalReason: null,
        migration: TAG,
        previousVersion: active.version,
        createdAt: now,
        updatedAt: now,
      });
      // At most one active version per key (unique partial index).
      await config.updateOne(
        { _id: active._id },
        { $set: { status: 'retired', retiredAt: now, updatedAt: now } },
      );
      await config.updateOne(
        { key: 'economy', version },
        { $set: { status: 'active', activatedAt: now, updatedAt: now } },
      );
    }

    for (const [collection, keys, options] of INDEXES) {
      await db.collection(collection).createIndex(keys, options);
    }
  },

  async down(db) {
    const config = db.collection(CONFIG);
    const added = await config.findOne({ key: 'economy', migration: TAG });
    if (added) {
      await config.deleteOne({ _id: added._id });
      if (added.status === 'active' && added.previousVersion) {
        const now = new Date();
        await config.updateOne(
          { key: 'economy', version: added.previousVersion },
          { $set: { status: 'active', retiredAt: null, updatedAt: now } },
        );
      }
    }
    for (const [collection, , options] of INDEXES) {
      await db
        .collection(collection)
        .dropIndex(options.name)
        .catch(() => undefined);
    }
  },
};
