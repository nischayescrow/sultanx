/**
 * M03 · new active `config_entries` versions for two keys:
 * - `season_calendar` (B8): the season list replaces `first_month_key`.
 *   S1 = 2026-12, 1 month, 1 pass; Ramadan season = 2027-01, 2 months, 2 passes.
 * - `rank`: `streak_scope` = `session` (Rank_Algorithm F#7, GDD 2026-10-21);
 *   the soft-reset table carries over.
 *
 * A key with no entry yet is left alone: the API seeds it from the registry
 * defaults on boot. A key already at the target payload is skipped, so `up`
 * can run twice. `down` deletes the version this migration added and
 * re-activates the one it retired. Restart the API afterwards (or wait 5
 * minutes) so the Redis copy `config:active:<key>` is refreshed.
 */
const COLLECTION = 'config_entries';
const TAG = 'm03';

const SEASONS = [
  { id: 1, start: '2026-12', months: 1, passes: 1 },
  { id: 2, start: '2027-01', months: 2, passes: 2 },
];

const TARGETS = [
  {
    key: 'season_calendar',
    reason: 'M03 B8: season list (S1 1 month, Ramadan 2 months)',
    isDone: (payload) =>
      JSON.stringify(payload?.seasons) === JSON.stringify(SEASONS),
    next: () => ({ seasons: SEASONS }),
  },
  {
    key: 'rank',
    reason: 'M03: rank streak scope = session (GDD 2026-10-21)',
    isDone: (payload) => payload?.streak_scope === 'session',
    next: (payload) => ({ ...payload, streak_scope: 'session' }),
  },
];

module.exports = {
  async up(db) {
    const coll = db.collection(COLLECTION);
    for (const target of TARGETS) {
      const active = await coll.findOne({ key: target.key, status: 'active' });
      if (!active || target.isDone(active.payload)) continue;

      const [latest] = await coll
        .find({ key: target.key })
        .sort({ version: -1 })
        .limit(1)
        .toArray();
      const now = new Date();
      const version = latest.version + 1;
      await coll.insertOne({
        key: target.key,
        version,
        status: 'draft',
        payload: target.next(active.payload),
        createdBy: null,
        activatedBy: null,
        activatedAt: null,
        retiredAt: null,
        reason: target.reason,
        migration: TAG,
        previousVersion: active.version,
        createdAt: now,
        updatedAt: now,
      });
      // At most one active version per key (unique partial index).
      await coll.updateOne(
        { _id: active._id },
        { $set: { status: 'retired', retiredAt: now, updatedAt: now } },
      );
      await coll.updateOne(
        { key: target.key, version },
        { $set: { status: 'active', activatedAt: now, updatedAt: now } },
      );
    }
  },

  async down(db) {
    const coll = db.collection(COLLECTION);
    for (const target of TARGETS) {
      const added = await coll.findOne({ key: target.key, migration: TAG });
      if (!added) continue;
      await coll.deleteOne({ _id: added._id });
      if (added.status === 'active' && added.previousVersion) {
        await coll.updateOne(
          { key: target.key, version: added.previousVersion },
          {
            $set: { status: 'active', retiredAt: null, updatedAt: new Date() },
          },
        );
      }
    }
  },
};
