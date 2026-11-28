/**
 * M26d · Test accounts. A partial index on `users.isTestAccount` (true only),
 * so the few QA test accounts can be listed without a collection scan (the
 * A/B exposure report leaves them out, Analytics #34). The schema declares the
 * same index, so a fresh database builds it at boot.
 *
 * Writes no documents. `up` can run any number of times. `down` drops the index.
 */
const COLLECTION = 'users';
const INDEX_NAME = 'isTestAccount_true';

async function indexNames(coll) {
  try {
    return (await coll.listIndexes().toArray()).map((i) => i.name);
  } catch {
    // NamespaceNotFound: the collection does not exist yet.
    return [];
  }
}

module.exports = {
  async up(db) {
    const coll = db.collection(COLLECTION);
    if ((await indexNames(coll)).includes(INDEX_NAME)) return;
    await coll.createIndex(
      { isTestAccount: 1 },
      { name: INDEX_NAME, partialFilterExpression: { isTestAccount: true } },
    );
  },

  async down(db) {
    const coll = db.collection(COLLECTION);
    if (!(await indexNames(coll)).includes(INDEX_NAME)) return;
    await coll.dropIndex(INDEX_NAME);
  },
};
