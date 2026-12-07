/**
 * MF10 · SR1 Play Time in seconds (Mission Machine #1, GDD 2026-11-03).
 * SR1 progress was counted in whole minutes per match; it is now counted in
 * seconds summed across matches (the catalog / admin target stays in
 * minutes; the API compares against target × 60).
 * - Every `mission-progress` item of an SR1 mission (looked up per season in
 *   `missions`) gets `count × 60` and the marker `countUnit: 'seconds'`.
 *   Items already carrying the marker are skipped, so `up` can run twice.
 * - Seconds lost to the old per-match floor cannot be recovered; existing
 *   players keep the minutes they had (now as seconds).
 * `down` divides marked SR1 counts by 60 (floored) and drops the marker.
 * Run it with the API deploy (new code + old minute counts would mix units).
 * Afterwards clear the Redis `driftgame:missionProgress:*` keys (or wait CACHE_TTL) so
 * no cached progress keeps the old values.
 */
const PROGRESS = 'mission-progress';
const MISSIONS = 'missions';
const MARK = 'seconds';
const PER_MINUTE = 60;

/** seasonId → SR1 missionIds. */
async function sr1BySeason(db) {
  const rows = await db
    .collection(MISSIONS)
    .find({ taskType: 'SR1' }, { projection: { seasonId: 1, missionId: 1 } })
    .toArray();

  const map = new Map();

  for (const r of rows) {
    if (!map.has(r.seasonId)) map.set(r.seasonId, []);
    map.get(r.seasonId).push(r.missionId);
  }

  return map;
}

module.exports = {
  async up(db) {
    for (const [seasonId, ids] of await sr1BySeason(db)) {
      await db.collection(PROGRESS).updateMany(
        {
          seasonId,
          progress: {
            $elemMatch: { missionId: { $in: ids }, countUnit: { $ne: MARK } },
          },
        },
        {
          $mul: { 'progress.$[el].count': PER_MINUTE },
          $set: { 'progress.$[el].countUnit': MARK },
        },
        {
          arrayFilters: [
            { 'el.missionId': { $in: ids }, 'el.countUnit': { $ne: MARK } },
          ],
        },
      );
    }
  },

  async down(db) {
    for (const [seasonId, ids] of await sr1BySeason(db)) {
      const docs = await db
        .collection(PROGRESS)
        .find({
          seasonId,
          progress: {
            $elemMatch: { missionId: { $in: ids }, countUnit: MARK },
          },
        })
        .toArray();
      for (const doc of docs) {
        const progress = doc.progress.map((item) => {
          if (!ids.includes(item.missionId) || item.countUnit !== MARK) {
            return item;
          }
          const { countUnit: _mark, ...rest } = item;
          return {
            ...rest,
            count: Math.floor((item.count ?? 0) / PER_MINUTE),
          };
        });
        await db
          .collection(PROGRESS)
          .updateOne({ _id: doc._id }, { $set: { progress } });
      }
    }
  },
};
