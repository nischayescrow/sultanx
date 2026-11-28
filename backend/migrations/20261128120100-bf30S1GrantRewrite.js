/**
 * BF30 · dev grant rewrite (Maulik §91.4, §81): the S1 rewards claimed on dev
 * under a placeholder id (`S1-<tier><F|P>`, item `pending_catalog`) move to
 * the final id (bf30-s1-final-ids.json) and go through the normal grant path.
 *
 * Per grant (`reward_grants`, kind `battle_pass`, pass S1, item a mapped
 * placeholder still `pending_catalog`):
 *   item.itemCode → the final id; item.status and the row back to `pending`;
 *   `meta.rewrittenFrom` = the placeholder, `meta.rewrite` = this tag.
 * The Battle Pass payout sweep (every 5 min, `BattlePassService.sweepPayouts`)
 * then re-runs `RewardGrantService.grant` on the row's own grant key: the item
 * goes to inventory (or `already_owned`) and the row is marked complete. The
 * grant key is the inventory audit id, so nothing is granted twice. No EV-017
 * for these cars (Maulik §81.3).
 *
 * - Runs after 20261128120000-bf30S1FinalIds and only once every final id is
 *   in the catalog seed: `up` stops with a message and writes nothing before.
 * - Idempotent: a rewritten grant no longer matches (its id is final), so a
 *   second run changes nothing; each write re-checks the old id + status.
 * - Production has no placeholder grants (§81 guard: a pass with unmapped
 *   placeholders is never live there), so `up` is a no-op there.
 *
 * Dry run (read only, counts only):
 *   node --env-file=.env scripts/bf30-s1-grant-rewrite-dryrun.mjs
 *
 * `down` puts the placeholder id back on rewritten grants the sweep has not
 * granted yet (item still `pending`); granted items stay in inventory.
 */
const {
  FINAL_IDS,
  missingFinalIds,
} = require('./20261128120000-bf30S1FinalIds.js');

const GRANTS = 'reward_grants';
const TAG = 'bf30S1GrantRewrite';
const KIND = 'battle_pass';
const PASS = 'S1';
const PENDING_CATALOG = 'pending_catalog';
const PENDING = 'pending';

/** `userIds` limits the run to those players (tests); all players by default. */
const scope = (userIds) => (userIds ? { userId: { $in: userIds } } : {});

const placeholderFilter = (userIds) => ({
  kind: KIND,
  'meta.passId': PASS,
  'item.itemCode': { $in: Object.keys(FINAL_IDS) },
  'item.status': PENDING_CATALOG,
  ...scope(userIds),
});

/**
 * Read only: what `up` would do. Counts per placeholder id, players, the
 * grants already rewritten (waiting for the sweep / granted) and the final ids
 * still missing from the catalog (`up` refuses while any).
 * `opts.hasItem(code)` overrides the catalog seed check (tests).
 */
async function plan(db, opts = {}) {
  const { hasItem, userIds } = opts;
  const grants = db.collection(GRANTS);
  const rows = await grants
    .find(placeholderFilter(userIds), {
      projection: { userId: 1, 'item.itemCode': 1 },
    })
    .toArray();
  const byCode = {};
  for (const r of rows) {
    byCode[r.item.itemCode] = (byCode[r.item.itemCode] ?? 0) + 1;
  }
  const rewritten = await grants
    .find(
      { kind: KIND, 'meta.rewrite': TAG, ...scope(userIds) },
      { projection: { status: 1, 'item.status': 1 } },
    )
    .toArray();
  const rewrittenByStatus = {};
  for (const r of rewritten) {
    const k = `${r.status}/${r.item?.status ?? 'none'}`;
    rewrittenByStatus[k] = (rewrittenByStatus[k] ?? 0) + 1;
  }
  return {
    toRewrite: rows.length,
    players: new Set(rows.map((r) => String(r.userId))).size,
    byCode,
    rewritten: rewritten.length,
    rewrittenByStatus,
    missingFinalIds: missingFinalIds(hasItem),
    rows,
  };
}

/** Rewrites the placeholder grants; returns how many it changed. */
async function rewrite(db, opts = {}) {
  const p = await plan(db, opts);
  if (p.toRewrite && p.missingFinalIds.length) {
    throw new Error(
      `${TAG}: ${p.missingFinalIds.length} final id(s) not in the catalog yet; add the S1 rows to catalog.items.json first (build_catalog.py, §91.1)`,
    );
  }
  const grants = db.collection(GRANTS);
  let changed = 0;
  for (const row of p.rows) {
    const from = row.item.itemCode;
    const now = new Date();
    const res = await grants.updateOne(
      { _id: row._id, 'item.itemCode': from, 'item.status': PENDING_CATALOG },
      {
        $set: {
          status: PENDING,
          'item.itemCode': FINAL_IDS[from],
          'item.status': PENDING,
          'item.assetType': null,
          'item.assetId': null,
          'meta.rewrittenFrom': from,
          'meta.rewrite': TAG,
          'meta.rewrittenAt': now,
          updatedAt: now,
        },
      },
    );
    changed += res.modifiedCount;
  }
  return changed;
}

module.exports = {
  TAG,
  FINAL_IDS,
  plan,
  rewrite,

  async up(db) {
    await rewrite(db);
  },

  async down(db) {
    const grants = db.collection(GRANTS);
    const rows = await grants
      .find(
        { kind: KIND, 'meta.rewrite': TAG, 'item.status': PENDING },
        { projection: { 'meta.rewrittenFrom': 1, 'item.itemCode': 1 } },
      )
      .toArray();
    for (const row of rows) {
      const now = new Date();
      await grants.updateOne(
        { _id: row._id, 'item.status': PENDING },
        {
          $set: {
            status: 'complete',
            'item.itemCode': row.meta.rewrittenFrom,
            'item.status': PENDING_CATALOG,
            updatedAt: now,
          },
          $unset: {
            'meta.rewrittenFrom': '',
            'meta.rewrite': '',
            'meta.rewrittenAt': '',
          },
        },
      );
    }
  },
};
