/**
 * M21 · Username is unique (Authentication data model: "Unique (DB
 * constraint)"; Rule 17). Builds a unique index on `users.firstName` that
 * ignores case, the same way the server already checks names (rename, My
 * names switch, sign-up: `Ahmed` and `ahmed` are one name).
 *
 * - Collation `en` strength 2 (case-insensitive); partial on string names, so
 *   the `null` default never collides.
 * - `up` stops without building when any duplicates exist and lists them
 *   (Player IDs). It never renames anyone: fixing duplicates needs a decision.
 * - The schema declares the same index, so a fresh database builds it at boot.
 *
 * Dry run (read only): node --env-file=.env scripts/m21-username-unique-dryrun.mjs
 *
 * `up` can run any number of times. `down` drops the index.
 */
const TAG = 'm21UsernameUnique';
const COLLECTION = 'users';
const INDEX_NAME = 'firstName_unique_ci';
const COLLATION = { locale: 'en', strength: 2 };
const LIST_LIMIT = 50;

async function indexNames(coll) {
  try {
    return (await coll.listIndexes().toArray()).map((i) => i.name);
  } catch {
    // NamespaceNotFound: the collection does not exist yet.
    return [];
  }
}

/** Read only: the duplicate name groups (ignoring case) and whether the index exists. */
async function plan(db) {
  const coll = db.collection(COLLECTION);
  const groups = await coll
    .aggregate(
      [
        { $match: { firstName: { $type: 'string' } } },
        {
          $group: {
            _id: '$firstName',
            n: { $sum: 1 },
            players: { $push: '$playerId' },
          },
        },
        { $match: { n: { $gt: 1 } } },
        { $sort: { n: -1 } },
      ],
      { collation: COLLATION, allowDiskUse: true },
    )
    .toArray();
  const present = (await indexNames(coll)).includes(INDEX_NAME);
  return {
    present,
    duplicates: groups.map((g) => ({
      name: g._id,
      count: g.n,
      players: g.players.map(String),
    })),
  };
}

module.exports = {
  INDEX_NAME,
  COLLATION,
  plan,

  async up(db) {
    const { present, duplicates } = await plan(db);
    if (present) {
      console.log(`[${TAG}] ${INDEX_NAME} already there`);
      return;
    }
    if (duplicates.length) {
      const shown = duplicates
        .slice(0, LIST_LIMIT)
        .map((d) => `${d.name} ×${d.count} (${d.players.join(', ')})`)
        .join('; ');
      throw new Error(
        `[${TAG}] ${duplicates.length} duplicate Username group(s), index not built: ${shown}`,
      );
    }
    await db.collection(COLLECTION).createIndex(
      { firstName: 1 },
      {
        name: INDEX_NAME,
        unique: true,
        collation: COLLATION,
        partialFilterExpression: { firstName: { $type: 'string' } },
      },
    );
    console.log(`[${TAG}] built ${INDEX_NAME}`);
  },

  async down(db) {
    const coll = db.collection(COLLECTION);
    if (!(await indexNames(coll)).includes(INDEX_NAME)) return;
    await coll.dropIndex(INDEX_NAME);
    console.log(`[${TAG}] dropped ${INDEX_NAME}`);
  },
};
