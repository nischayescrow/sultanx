/**
 * M13 · Customer Support rule 17 (2026-11-18): every ban has a case.
 *
 * A blocked Captain with no active suspension (an older DriftGameAdmin block
 * with `bannedAt`, or any path that skipped the reason) is a permanent ban for
 * "Terms of Service violation". `up` gives each such ban its case, as the API
 * does at sign-in (`SuspensionService.caseForBan`):
 * - reason category `other` (APP-12 shows "Terms of Service violation"),
 *   no end date, made by the server (`createdBy` null), no report case;
 * - case number `SX-BAN-<n>` from the same `appeal` counter the API uses;
 * - starts at the old `bannedAt` (now when there is none);
 * - the account's `bannedAt` is cleared as Users → Block does, so a Reverse
 *   on the one appeal reinstates the Captain (rule 20).
 * Staff accounts and accounts being deleted are left alone. A second run
 * finds nothing (each such account now has its active case).
 *
 * Dry run (read only, counts): node --env-file=.env scripts/m13-no-case-bans-dryrun.mjs
 *
 * `down`: removes the cases this migration made that are still active and
 * have no appeal, and puts each account's old `bannedAt` back.
 */
const STAFF_ROLES = [1, 2, 3, 4, 5, 6, 7, 8]; // 8 = QA (M26d)
const BLOCKED = 0;
const OFFLINE = 0;
const NO_CASE_BAN_REASON = 'other';
/** `SupportRepository` COUNTER_START.appeal. */
const APPEAL_COUNTER_START = 30000;
const SOURCE = 'm13NoCaseBans';

/** The driver returns the document (v6+) or `{ value }` (older). */
function seqOf(res) {
  const doc = res && res.value !== undefined && res.seq === undefined ? res.value : res;
  return doc.seq;
}

/**
 * Blocked players and which of them have no active suspension and are not
 * being deleted. `scope` narrows the users (the e2e uses its own guest).
 */
async function scan(db, scope = {}) {
  const blocked = await db
    .collection('users')
    .find(
      { ...scope, accStatus: BLOCKED, role: { $nin: STAFF_ROLES } },
      { projection: { _id: 1, bannedAt: 1 } },
    )
    .toArray();
  if (blocked.length === 0) return { blocked, cased: 0, deleting: 0, todo: [] };
  const ids = blocked.map((u) => u._id);
  const [cased, deleting] = await Promise.all([
    db
      .collection('suspensions')
      .distinct('userId', { userId: { $in: ids }, status: 'active' }),
    db
      .collection('account-deletion-requests')
      .distinct('userId', { userId: { $in: ids }, status: 'deleting' }),
  ]);
  const skip = new Set([...cased, ...deleting].map(String));
  return {
    blocked,
    cased: cased.length,
    deleting: deleting.length,
    todo: blocked.filter((u) => !skip.has(String(u._id))),
  };
}

/** Read only: what `up` would do. */
async function plan(db, scope = {}) {
  const s = await scan(db, scope);
  return {
    counts: {
      blocked_players: s.blocked.length,
      with_active_case: s.cased,
      being_deleted: s.deleting,
      cases_to_make: s.todo.length,
      of_which_with_bannedAt: s.todo.filter((u) => u.bannedAt).length,
    },
  };
}

/** Gives each ban without a case its case. `scope` as in {@link scan}. */
async function backfill(db, scope = {}) {
  const now = new Date();
  let made = 0;
  let raced = 0;
  for (const user of (await scan(db, scope)).todo) {
    const counter = await db
      .collection('support_counters')
      .findOneAndUpdate(
        { _id: 'appeal' },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after' },
      );
    const bannedAt = user.bannedAt || null;
    try {
      await db.collection('suspensions').insertOne({
        caseNo: `SX-BAN-${APPEAL_COUNTER_START + seqOf(counter)}`,
        userId: user._id,
        reason: NO_CASE_BAN_REASON,
        caseId: null,
        startsAt: bannedAt || now,
        endsAt: null,
        durationDays: null,
        status: 'active',
        createdBy: null,
        note: null,
        appealTicketId: null,
        liftedAt: null,
        // For `down` only (not in the API schema).
        source: SOURCE,
        legacyBannedAt: bannedAt,
        createdAt: now,
        updatedAt: now,
        __v: 0,
      });
    } catch (error) {
      // A sign-in gave this ban its case meanwhile (one active per account).
      if (error && error.code === 11000) {
        raced += 1;
        continue;
      }
      throw error;
    }
    await db
      .collection('users')
      .updateOne(
        { _id: user._id, accStatus: BLOCKED },
        { $set: { bannedAt: null, liveStatus: OFFLINE } },
      );
    made += 1;
  }
  return { made, raced };
}

module.exports = {
  STAFF_ROLES,
  NO_CASE_BAN_REASON,
  APPEAL_COUNTER_START,
  SOURCE,
  plan,
  backfill,

  async up(db) {
    const { made, raced } = await backfill(db);
    console.log(
      `m13NoCaseBans up: ${made} cases made` +
        (raced ? `, ${raced} already had one from a sign-in` : ''),
    );
  },

  async down(db) {
    const rows = await db
      .collection('suspensions')
      .find(
        { source: SOURCE, status: 'active', appealTicketId: null },
        { projection: { _id: 1, userId: 1, legacyBannedAt: 1 } },
      )
      .toArray();
    for (const row of rows) {
      await db.collection('suspensions').deleteOne({ _id: row._id });
      await db
        .collection('users')
        .updateOne(
          { _id: row.userId, accStatus: BLOCKED },
          { $set: { bannedAt: row.legacyBannedAt || null } },
        );
    }
    console.log(`m13NoCaseBans down: ${rows.length} cases removed`);
  },
};
