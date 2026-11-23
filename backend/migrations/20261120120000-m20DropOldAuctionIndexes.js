/**
 * M20 · Maulik §36.1: drop the old plate-lease indexes on `plate_auctions`
 * again, if they are there.
 *
 * `m20PlateLeaseCleanup` dropped them once, but a server still running the
 * pre-M20 schema (autoIndex on boot) can build them again. The old unique
 * index `plateAssetId_1_seasonId_1` (partial on scheduled/live) then sees
 * every open M20 auction as a duplicate of the first one.
 *
 * - Reads `listIndexes` first and drops only the old names it finds; a
 *   missing index or a missing collection is not an error.
 * - No M20 schema declares these indexes (backend and admin), so boot can't
 *   build them again once the M20 code is deployed. Order on any DB: deploy
 *   the M20 code, then `migrate:up`.
 *
 * Dry run (read only): node --env-file=.env scripts/m20-drop-old-auction-indexes.mjs
 * (dev only; `--apply` drops, Maulik §42.6)
 *
 * `up` can run any number of times. `down` does nothing: no code uses the
 * old indexes, and building them again would block M20 auctions.
 */
const TAG = 'm20DropOldAuctionIndexes';
const COLLECTION = 'plate_auctions';
const OLD_INDEXES = [
  'plateAssetId_1_seasonId_1',
  'plateAssetId_1',
  'seasonId_1',
];

async function indexNames(coll) {
  try {
    return (await coll.listIndexes().toArray()).map((i) => i.name);
  } catch {
    // NamespaceNotFound: the collection does not exist yet.
    return [];
  }
}

/** Read only: the old indexes `up` would drop. */
async function plan(db) {
  const present = await indexNames(db.collection(COLLECTION));
  return { drop: OLD_INDEXES.filter((n) => present.includes(n)) };
}

module.exports = {
  OLD_INDEXES,
  plan,

  async up(db) {
    const coll = db.collection(COLLECTION);
    const { drop } = await plan(db);
    const dropped = [];
    for (const name of drop) {
      try {
        await coll.dropIndex(name);
        dropped.push(name);
      } catch (error) {
        // Gone in between (another runner): nothing to do.
        if (error?.codeName !== 'IndexNotFound' && error?.code !== 27)
          throw error;
      }
    }
    console.log(
      `[${TAG}] dropped: ${dropped.length ? dropped.join(', ') : 'none'}`,
    );
  },

  async down() {
    console.log(`[${TAG}] down: nothing to restore`);
  },
};
