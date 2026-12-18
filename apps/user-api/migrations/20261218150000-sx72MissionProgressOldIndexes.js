/**
 * SX-72 (QA-030, Kanak TC-757): `mission-progress` now keeps ONE document per
 * Captain per season (`{ userId, seasonId }`, unique, mission-progress.schema.ts).
 * Databases created under the older per-mission shape still carry its unique
 * indexes, e.g. `userId_1_missionId_1_windowKey_1` and `userId_1_missionId_1`.
 * Every current document has no `missionId` / `windowKey` (null in the index),
 * so the first new-season document of a Captain is a duplicate key: after a
 * season change `GET /missions/board` answers 500 for every Captain and
 * `MissionEvaluatorService.applyForSettledMatch` fails on match settlement.
 *
 * - `up` drops every UNIQUE index on `mission-progress` whose keys include
 *   `missionId` or `windowKey` (the old shape). The `_id_` index and the
 *   schema's `userId_1_seasonId_1` are never touched. Non-unique leftovers
 *   are harmless and kept. Safe to run any number of times.
 * - `down` does nothing on purpose: rebuilding those unique indexes fails on
 *   the current data (many `missionId: null` documents per Captain) and would
 *   bring the 500s back.
 * - Run with `npm run migrate:up` (migrate.yml) on every environment before
 *   the first season reset (Season 1 ends 31 Jan 2027 21:00 UTC).
 */
const TAG = 'sx72MissionProgressOldIndexes';
const COLLECTION = 'mission-progress';
const OLD_FIELDS = ['missionId', 'windowKey'];

async function oldUniqueIndexes(coll) {
  let indexes;
  try {
    indexes = await coll.listIndexes().toArray();
  } catch {
    // NamespaceNotFound: the collection does not exist yet.
    return [];
  }
  return indexes.filter(
    (i) =>
      i.name !== '_id_' &&
      i.unique === true &&
      Object.keys(i.key).some((field) => OLD_FIELDS.includes(field)),
  );
}

module.exports = {
  OLD_FIELDS,

  async up(db) {
    const coll = db.collection(COLLECTION);
    const old = await oldUniqueIndexes(coll);
    if (old.length === 0) {
      console.log(`[${TAG}] no old unique index on ${COLLECTION}`);
      return;
    }
    for (const index of old) {
      await coll.dropIndex(index.name);
      console.log(`[${TAG}] dropped ${index.name} on ${COLLECTION}`);
    }
  },

  async down() {
    console.log(
      `[${TAG}] nothing to undo: the old unique indexes cannot be rebuilt on per-season documents`,
    );
  },
};
