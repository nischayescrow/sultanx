/**
 * M21 · Rename Card stack fill (Maulik §40). The RNC-001 stack
 * (`player-inventory.renameCards`) is the one count from M21 on; this fills
 * it once for accounts made before, at today's M09 count:
 *
 *   starter (1) + Level 12 / reward RNC grants + STO-27 / Support / moderation
 *   rows − renames that used a card
 *
 * It rebuilds the matching audit rows (`rename_card_credits`, `migrated: true`)
 * so Σ rows = stack: `starter:<userId>` +1, `grant:<grantKey>` +1 per RNC
 * grant (granted or pending_catalog), `rename:<userId>:<historyRowId>` −1 per
 * card rename (name history kind not `switch` / `removed`). Rows already there
 * (packs, Support, moderation, live grants or renames) are kept as they are.
 *
 * - An account is done once its `starter:<userId>` row exists (new accounts
 *   get it at sign-up), so `up` can run any number of times.
 * - Live renames made after deploy write their own −1 rows; they are the
 *   newest name changes, so only the older card renames get rebuilt rows.
 * - `up` stops without writing when any account would go below 0 and lists
 *   them (Player IDs): it never clamps on its own; that needs a decision.
 *   Decided accounts (`FILL_TO_ZERO`) get one `migration_fill` row up to 0.
 * - Inventories with no user (orphans) are reported and skipped.
 *
 * Dry run (read only): node --env-file=.env scripts/m21-rename-card-stack-dryrun.mjs
 *
 * `down` deletes the `migrated` rows and takes their sum back off the stack.
 */
const TAG = 'm21RenameCardStack';
const INVENTORIES = 'player-inventory';
const ROWS = 'rename_card_credits';
const GRANTS = 'reward_grants';
const HISTORY = 'user_name_history';
const USERS = 'users';
const RNC_PREFIX = '^RNC-';
const GRANT_STATUSES = ['granted', 'pending_catalog'];
const LIST_LIMIT = 50;
/**
 * Accounts decided to start at 0 instead of below 0: one `migration_fill:<userId>`
 * row makes up the difference. 6317479788 (dev): 1 starter − 2 renames of
 * 2026-10-15 (pre-M16 rows, no kind) = −1; Kanak, with Maulik's yes, 2026-11-21.
 */
const FILL_TO_ZERO = new Set(['6317479788']);

const key = (id) => String(id);

function groupBy(list, field) {
  const map = new Map();
  for (const item of list) {
    const k = key(item[field]);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(item);
  }
  return map;
}

/**
 * Read only: per account, the rows `up` would write and the stack it would
 * set, the distribution of stack values, accounts that would go below 0,
 * accounts already done (and whether their stack matches their rows), orphans.
 */
async function plan(db) {
  const inventories = await db
    .collection(INVENTORIES)
    .find({}, { projection: { userId: 1, renameCards: 1, createdAt: 1 } })
    .toArray();
  const userIds = inventories.map((i) => i.userId);
  const users = new Map(
    (
      await db
        .collection(USERS)
        .find({ _id: { $in: userIds } }, { projection: { playerId: 1 } })
        .toArray()
    ).map((u) => [key(u._id), u.playerId ?? null]),
  );
  const rows = groupBy(
    await db
      .collection(ROWS)
      .find(
        { userId: { $in: userIds } },
        { projection: { userId: 1, qty: 1, ref: 1, source: 1 } },
      )
      .toArray(),
    'userId',
  );
  const grants = groupBy(
    await db
      .collection(GRANTS)
      .find(
        {
          userId: { $in: userIds },
          'item.itemCode': { $regex: RNC_PREFIX },
          'item.status': { $in: GRANT_STATUSES },
        },
        { projection: { userId: 1, grantKey: 1, createdAt: 1 } },
      )
      .toArray(),
    'userId',
  );
  const renames = groupBy(
    await db
      .collection(HISTORY)
      .find(
        { userId: { $in: userIds }, kind: { $nin: ['switch', 'removed'] } },
        { projection: { userId: 1, changedAt: 1 } },
      )
      .sort({ changedAt: 1, _id: 1 })
      .toArray(),
    'userId',
  );

  const todo = [];
  const done = [];
  const orphans = [];
  for (const inv of inventories) {
    const uid = key(inv.userId);
    if (!users.has(uid)) {
      orphans.push(uid);
      continue;
    }
    const playerId = users.get(uid);
    const have = rows.get(uid) ?? [];
    const sum = have.reduce((n, r) => n + Number(r.qty ?? 0), 0);
    const stack = typeof inv.renameCards === 'number' ? inv.renameCards : null;
    const refs = new Set(have.map((r) => r.ref));
    if (refs.has(`starter:${uid}`)) {
      done.push({ userId: uid, playerId, stack, sum });
      continue;
    }

    const write = [
      {
        ref: `starter:${uid}`,
        qty: 1,
        source: 'starter',
        at: inv.createdAt ?? null,
      },
    ];
    for (const g of grants.get(uid) ?? []) {
      const ref = `grant:${g.grantKey}`;
      if (!refs.has(ref)) {
        write.push({ ref, qty: 1, source: 'reward', at: g.createdAt ?? null });
      }
    }
    const cardRenames = renames.get(uid) ?? [];
    const liveRenames = have.filter((r) => r.source === 'rename').length;
    for (const h of cardRenames.slice(
      0,
      Math.max(0, cardRenames.length - liveRenames),
    )) {
      const ref = `rename:${uid}:${key(h._id)}`;
      if (!refs.has(ref)) {
        write.push({ ref, qty: -1, source: 'rename', at: h.changedAt ?? null });
      }
    }
    let target = sum + write.reduce((n, w) => n + w.qty, 0);
    if (target < 0 && FILL_TO_ZERO.has(String(playerId))) {
      // A decided case: one row lifts the account to 0 (Σ rows = stack).
      write.push({
        ref: `migration_fill:${uid}`,
        qty: -target,
        source: 'migration_fill',
        at: null,
      });
      target = 0;
    }
    todo.push({
      userId: uid,
      playerId,
      stack,
      sum,
      target,
      write,
      parts: {
        grants: (grants.get(uid) ?? []).length,
        rows: have.length,
        cardRenames: cardRenames.length,
      },
    });
  }

  const distribution = {};
  for (const t of todo) {
    distribution[t.target] = (distribution[t.target] ?? 0) + 1;
  }
  const rowsByKind = { starter: 0, reward: 0, rename: 0, migration_fill: 0 };
  for (const t of todo) for (const w of t.write) rowsByKind[w.source] += 1;
  return {
    inventories: inventories.length,
    accounts: todo.length + done.length,
    todo,
    done,
    doneMismatch: done.filter((d) => (d.stack ?? 0) !== d.sum),
    negatives: todo.filter((t) => t.target < 0),
    distribution,
    rowsByKind,
    orphans,
  };
}

async function fillOne(db, account, session) {
  const opts = session ? { session } : {};
  const rows = db.collection(ROWS);
  const now = new Date();
  const seen = new Set(
    (
      await rows
        .find(
          { ref: { $in: account.write.map((w) => w.ref) } },
          { ...opts, projection: { ref: 1 } },
        )
        .toArray()
    ).map((r) => r.ref),
  );
  const docs = account.write
    .filter((w) => !seen.has(w.ref))
    .map((w) => ({
      userId: account.userIdObj,
      qty: w.qty,
      source: w.source,
      ref: w.ref,
      staffId: null,
      migrated: true,
      createdAt: w.at ?? now,
    }));
  if (docs.length) await rows.insertMany(docs, opts);
  const [agg] = await rows
    .aggregate(
      [
        { $match: { userId: account.userIdObj } },
        { $group: { _id: null, n: { $sum: '$qty' } } },
      ],
      opts,
    )
    .toArray();
  const sum = agg?.n ?? 0;
  if (sum < 0) {
    throw new Error(
      `[${TAG}] ${account.playerId ?? account.userId} would hold ${sum}`,
    );
  }
  await db
    .collection(INVENTORIES)
    .updateOne(
      { userId: account.userIdObj },
      { $set: { renameCards: sum } },
      opts,
    );
  return docs.length;
}

async function inTransaction(client, fn) {
  if (process.env.MONGO_TRANSACTIONS !== 'true' || !client) return fn(null);
  const session = client.startSession();
  try {
    let out;
    await session.withTransaction(async () => {
      out = await fn(session);
    });
    return out;
  } finally {
    await session.endSession();
  }
}

module.exports = {
  plan,

  async up(db, client) {
    const p = await plan(db);
    if (p.negatives.length) {
      const shown = p.negatives
        .slice(0, LIST_LIMIT)
        .map((n) => `${n.playerId ?? n.userId} ${n.target}`)
        .join('; ');
      throw new Error(
        `[${TAG}] ${p.negatives.length} account(s) would go below 0, nothing written: ${shown}`,
      );
    }
    const { ObjectId } = require('mongodb');
    let accounts = 0;
    let written = 0;
    for (const account of p.todo) {
      account.userIdObj = new ObjectId(account.userId);
      written += await inTransaction(client, (s) => fillOne(db, account, s));
      accounts += 1;
    }
    console.log(
      `[${TAG}] filled ${accounts} account(s), ${written} audit row(s); ${p.done.length} already done; ${p.orphans.length} orphan inventories skipped`,
    );
  },

  async down(db, client) {
    const rows = db.collection(ROWS);
    const byUser = await rows
      .aggregate([
        { $match: { migrated: true } },
        { $group: { _id: '$userId', n: { $sum: '$qty' } } },
      ])
      .toArray();
    for (const u of byUser) {
      await inTransaction(client, async (session) => {
        const opts = session ? { session } : {};
        await rows.deleteMany({ userId: u._id, migrated: true }, opts);
        await db
          .collection(INVENTORIES)
          .updateOne({ userId: u._id }, { $inc: { renameCards: -u.n } }, opts);
      });
    }
    console.log(
      `[${TAG}] took back migrated rows of ${byUser.length} account(s)`,
    );
  },
};
