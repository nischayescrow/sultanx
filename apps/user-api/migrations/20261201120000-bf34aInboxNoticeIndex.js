/**
 * BF34a · Maulik §112 #4 (Ashish rows 20–21): Captain's history finds the
 * ADM-17b Inbox notices sent to one Captain by `after.userIds` on
 * `admin_audit_log` rows (target `inbox_notice:<id>`), newest first. This
 * index serves that query: `{ 'after.userIds': 1, at: -1 }`.
 *
 * - Builds the index only if it is missing; `up` can run any number of times.
 * - `down` drops it (nothing else).
 * - Not declared in the schema on purpose, so no server start builds it:
 *   it runs with the pending `bf34bRankCarryPct` (dev with Kanak's yes +
 *   Maulik's OK; staging / production at deploy).
 */
const TAG = 'bf34aInboxNoticeIndex';
const COLLECTION = 'admin_audit_log';
const INDEX_NAME = 'after_userIds_at';
const KEYS = { 'after.userIds': 1, at: -1 };

async function indexNames(coll) {
  try {
    return (await coll.listIndexes().toArray()).map((i) => i.name);
  } catch {
    // NamespaceNotFound: the collection does not exist yet.
    return [];
  }
}

module.exports = {
  INDEX_NAME,
  KEYS,

  async up(db) {
    const coll = db.collection(COLLECTION);
    if ((await indexNames(coll)).includes(INDEX_NAME)) {
      console.log(`[${TAG}] ${INDEX_NAME} already there`);
      return;
    }
    await coll.createIndex(KEYS, { name: INDEX_NAME });
    console.log(`[${TAG}] built ${INDEX_NAME} on ${COLLECTION}`);
  },

  async down(db) {
    const coll = db.collection(COLLECTION);
    if (!(await indexNames(coll)).includes(INDEX_NAME)) {
      console.log(`[${TAG}] ${INDEX_NAME} not there`);
      return;
    }
    await coll.dropIndex(INDEX_NAME);
    console.log(`[${TAG}] dropped ${INDEX_NAME}`);
  },
};
