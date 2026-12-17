/**
 * BF71 · Level Rewards #14: a level whose item came later than the level-up is
 * handed over by the server (LevelItemHandOverService), from the level's
 * `reward_grants` row (`item.status: pending_catalog`).
 *
 * 1. Two partial indexes for the hand-over job.
 * 2. Accounts made before the L1 reward (M15), or levelled up before level
 *    rewards were recorded (M08), have no row for some levels they reached, so
 *    nothing would ever arrive. Each missing level (L1 … the account's level)
 *    gets a waiting row: no RC (`rc: null`), `meta.migration` = bf71. Accounts
 *    without an inventory are skipped (nothing can be given to them).
 *
 * The account levels are read first and the rows written 5 s later, so a
 * level-up that is being paid at that moment has its own row by then and keeps
 * its RC. `up` can run twice (a second run adds nothing). `down` removes the
 * rows still waiting and the indexes; an item already handed over stays.
 */
const TAG = 'bf71';
const GRANTS = 'reward_grants';
const CAP = 50;
const USER_BATCH = 500;
const SETTLE_MS = 5000;

const INDEXES = [
  {
    keys: { 'meta.level': 1, _id: 1 },
    options: {
      name: 'waiting_level_items',
      partialFilterExpression: {
        kind: 'level_up',
        'item.status': 'pending_catalog',
      },
    },
  },
  {
    keys: { 'meta.handOver.at': 1 },
    options: {
      name: 'unfinished_hand_overs',
      partialFilterExpression: { 'meta.handOver.done': false },
    },
  },
];

const levelUpKey = (userId, level) => `level_up:${String(userId)}:${level}`;

/** The waiting rows an account of this level is missing. */
function missingRows(user, haveKeys, table, now) {
  const top = Math.min(Math.max(Math.floor(Number(user.level) || 1), 1), CAP);
  const rows = [];
  for (let level = 1; level <= top; level++) {
    const reward = table.get(level);
    const grantKey = levelUpKey(user._id, level);
    if (!reward || haveKeys.has(grantKey)) continue;
    rows.push({
      userId: user._id,
      kind: 'level_up',
      grantKey,
      status: 'complete',
      rc: null,
      item: {
        itemCode: reward.item_id,
        status: 'pending_catalog',
        assetType: null,
        assetId: null,
      },
      meta: {
        level,
        category: reward.category,
        rarity: reward.rarity,
        placeholder: reward.placeholder,
        migration: TAG,
      },
      createdAt: now,
      updatedAt: now,
    });
  }
  return rows;
}

async function indexNames(coll) {
  try {
    return (await coll.listIndexes().toArray()).map((i) => i.name);
  } catch {
    // NamespaceNotFound: the collection does not exist yet.
    return [];
  }
}

module.exports = {
  TAG,
  INDEXES,
  missingRows,

  async up(db, _client, opts = {}) {
    const grants = db.collection(GRANTS);
    const have = await indexNames(grants);
    for (const { keys, options } of INDEXES) {
      if (!have.includes(options.name)) await grants.createIndex(keys, options);
    }

    const users = await db
      .collection('users')
      .find({}, { projection: { level: 1 } })
      .toArray();
    if (!users.length) return;
    const active = await db
      .collection('config_entries')
      .findOne({ key: 'level_rewards', status: 'active' });
    const levels = active && active.payload && active.payload.levels;
    if (!Array.isArray(levels)) {
      throw new Error(
        `[${TAG}] no active level_rewards config: start the API once (it seeds it), then run this again`,
      );
    }
    const table = new Map(levels.map((row) => [row.level, row]));
    await new Promise((r) => setTimeout(r, opts.settleMs ?? SETTLE_MS));

    const now = new Date();
    let accounts = 0;
    let added = 0;
    for (let i = 0; i < users.length; i += USER_BATCH) {
      const batch = users.slice(i, i + USER_BATCH);
      const ids = batch.map((u) => u._id);
      const [rows, inventories] = await Promise.all([
        grants
          .find(
            { userId: { $in: ids }, kind: 'level_up' },
            { projection: { grantKey: 1 } },
          )
          .toArray(),
        db
          .collection('player-inventory')
          .find({ userId: { $in: ids } }, { projection: { userId: 1 } })
          .toArray(),
      ]);
      const haveKeys = new Set(rows.map((r) => r.grantKey));
      const withInventory = new Set(inventories.map((d) => String(d.userId)));
      const missing = batch
        .filter((u) => withInventory.has(String(u._id)))
        .map((u) => missingRows(u, haveKeys, table, now))
        .filter((list) => list.length);
      if (!missing.length) continue;
      const res = await grants.bulkWrite(
        missing.flat().map((row) => ({
          updateOne: {
            filter: { grantKey: row.grantKey },
            update: { $setOnInsert: row },
            upsert: true,
          },
        })),
        { ordered: false },
      );
      accounts += missing.length;
      added += res.upsertedCount;
    }
    console.log(
      `[${TAG}] ${added} waiting level row(s) added for ${accounts} account(s)`,
    );
  },

  async down(db) {
    const grants = db.collection(GRANTS);
    const res = await grants.deleteMany({
      'meta.migration': TAG,
      kind: 'level_up',
      'item.status': 'pending_catalog',
    });
    console.log(`[${TAG}] ${res.deletedCount} waiting level row(s) removed`);
    const have = await indexNames(grants);
    for (const { options } of INDEXES) {
      if (have.includes(options.name)) await grants.dropIndex(options.name);
    }
  },
};
