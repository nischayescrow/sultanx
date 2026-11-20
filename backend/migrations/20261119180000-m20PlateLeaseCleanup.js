/**
 * M20 · Number plates: the old lease model (seasonal leases T1–T6,
 * re-auction, season-end unequip) is gone (Number Plate Economy #1: one
 * owner forever). This cleans up what the old model left in the database.
 *
 * - `plate_auctions`: the old unique index `plateAssetId_1_seasonId_1`
 *   (partial on scheduled/live) is dropped, with the plain `plateAssetId_1`
 *   and `seasonId_1`. New auctions have neither field, so the old unique
 *   index would see every open M20 auction as a duplicate of the first.
 * - Old-model auctions (no `plateKey`) still scheduled or live with no bid
 *   holding RG are cancelled (`closeReason: cancelled`); the M20 close
 *   cannot settle them. If any such auction still holds RG (an `active` or
 *   `pending` bid), `up` stops and changes nothing: those escrows need a
 *   ledger refund first (open question for Maulik).
 * - `plate_lease_registry`: active rows are retired (`isActive: false`);
 *   no code reads the collection any more. The rows stay for audit.
 * - Leased Garage rows (`ownPlateNumbers[].expiresAt`) are only counted:
 *   they keep working until they expire. Converting them to permanent
 *   plates is an open question (Maulik / Ashish).
 *
 * Dry run (read only, counts): node --env-file=.env scripts/m20-plate-lease-dryrun.mjs
 *
 * `up` can run twice (a second run finds nothing). `down` re-opens the
 * auctions and re-activates the registry rows this migration changed; it
 * does not recreate the old indexes (no code uses them).
 */
const TAG = 'm20PlateLeaseCleanup';
const OPEN = ['scheduled', 'live'];
const HOLDS_RG = ['active', 'pending'];
const OLD_AUCTION_INDEXES = [
  'plateAssetId_1_seasonId_1',
  'plateAssetId_1',
  'seasonId_1',
];

const legacyAuction = { plateKey: { $exists: false } };

async function indexNames(coll) {
  try {
    return (await coll.indexes()).map((i) => i.name);
  } catch {
    // NamespaceNotFound: the collection does not exist yet.
    return [];
  }
}

async function scan(db) {
  const auctions = db.collection('plate_auctions');
  const legacyOpen = await auctions
    .find(
      { ...legacyAuction, status: { $in: OPEN } },
      { projection: { _id: 1, status: 1 } },
    )
    .toArray();
  const legacyTotal = await auctions.countDocuments(legacyAuction);
  const openIds = legacyOpen.map((a) => a._id);
  const held = openIds.length
    ? await db
        .collection('plate_bids')
        .aggregate([
          {
            $match: { auctionId: { $in: openIds }, status: { $in: HOLDS_RG } },
          },
          {
            $group: {
              _id: '$auctionId',
              bids: { $sum: 1 },
              rg: { $sum: '$amount' },
            },
          },
        ])
        .toArray()
    : [];
  const heldIds = new Set(held.map((h) => String(h._id)));
  const leases = db.collection('plate_lease_registry');
  const [leaseActive, leaseTotal] = await Promise.all([
    leases.countDocuments({ isActive: true }),
    leases.countDocuments({}),
  ]);
  const now = new Date();
  const [leased] = await db
    .collection('player-inventory')
    .aggregate([
      { $match: { 'ownPlateNumbers.expiresAt': { $ne: null } } },
      { $unwind: '$ownPlateNumbers' },
      { $match: { 'ownPlateNumbers.expiresAt': { $ne: null } } },
      {
        $group: {
          _id: null,
          rows: { $sum: 1 },
          players: { $addToSet: '$userId' },
          live: {
            $sum: {
              $cond: [{ $gt: ['$ownPlateNumbers.expiresAt', now] }, 1, 0],
            },
          },
        },
      },
    ])
    .toArray();
  const present = await indexNames(auctions);
  return {
    legacyOpen,
    legacyTotal,
    held,
    toCancel: legacyOpen.filter((a) => !heldIds.has(String(a._id))),
    leaseActive,
    leaseTotal,
    leased: {
      rows: leased?.rows ?? 0,
      players: leased?.players?.length ?? 0,
      live: leased?.live ?? 0,
    },
    oldIndexes: OLD_AUCTION_INDEXES.filter((n) => present.includes(n)),
  };
}

/** Read only: what `up` would do. */
async function plan(db) {
  const s = await scan(db);
  return {
    counts: {
      old_auction_indexes_to_drop: s.oldIndexes,
      legacy_auctions_total: s.legacyTotal,
      legacy_auctions_open: s.legacyOpen.length,
      legacy_open_holding_rg: s.held.length,
      legacy_rg_held: s.held.reduce((n, h) => n + h.rg, 0),
      legacy_auctions_to_cancel: s.toCancel.length,
      lease_registry_rows: s.leaseTotal,
      lease_registry_active_to_retire: s.leaseActive,
      leased_garage_rows: s.leased.rows,
      leased_garage_rows_not_expired: s.leased.live,
      leased_garage_players: s.leased.players,
    },
    blocked: s.held.length > 0,
  };
}

module.exports = {
  plan,

  async up(db) {
    const s = await scan(db);
    if (s.held.length > 0) {
      throw new Error(
        `${TAG}: ${s.held.length} old-model auction(s) still hold RG in bids; refund them through the ledger first. Nothing changed.`,
      );
    }
    const auctions = db.collection('plate_auctions');
    for (const name of s.oldIndexes) {
      await auctions.dropIndex(name);
    }
    const now = new Date();
    for (const a of s.toCancel) {
      await auctions.updateOne(
        { _id: a._id, status: a.status },
        {
          $set: {
            status: 'cancelled',
            closeReason: 'cancelled',
            m20: { tag: TAG, from: a.status, at: now },
            updatedAt: now,
          },
        },
      );
    }
    if (s.leaseActive > 0) {
      await db
        .collection('plate_lease_registry')
        .updateMany(
          { isActive: true },
          {
            $set: {
              isActive: false,
              m20RetiredAt: now,
              m20Tag: TAG,
              updatedAt: now,
            },
          },
        );
    }
  },

  async down(db) {
    const auctions = db.collection('plate_auctions');
    const changed = await auctions
      .find({ 'm20.tag': TAG }, { projection: { _id: 1, m20: 1 } })
      .toArray();
    for (const a of changed) {
      await auctions.updateOne(
        { _id: a._id },
        {
          $set: { status: a.m20.from, closeReason: null },
          $unset: { m20: '' },
        },
      );
    }
    await db
      .collection('plate_lease_registry')
      .updateMany(
        { m20Tag: TAG },
        { $set: { isActive: true }, $unset: { m20RetiredAt: '', m20Tag: '' } },
      );
  },
};
