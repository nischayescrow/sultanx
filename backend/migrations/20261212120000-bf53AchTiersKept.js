/**
 * BF53 · QA TC-277 (GDD Achievements: titles are kept for life; ACH-002 Win
 * in a row resets only the streak count on a loss).
 *
 * Server-settled matches wrote only the counter, never `unlockedTiers`, so an
 * ACH-002 tier earned with 2 wins in a row showed as not earned again after
 * the next loss (the title stayed in the inventory). The settle now writes the
 * tier; this puts back the tiers already paid.
 *
 * Every `achievement_tier` reward grant (meta.achId + meta.tier) adds its tier
 * to `achievement-progress.tasks.<task>.unlockedTiers`, with the grant time as
 * `unlockedAt.<tier>` when none is set. Each tier it adds is listed in
 * `bf53.addedTiers` ("WIN_IN_ROW:1"), each time it sets in `bf53.addedAt`, so
 * `down` removes only those.
 *
 * `up` can run twice (a second run adds nothing). Players with no progress doc
 * are skipped (the doc is created on their next read). Afterwards the view
 * caches expire on their own TTL; a progress write clears them at once.
 */
const PROGRESS = 'achievement-progress';
const GRANTS = 'reward_grants';

/** ACH ids are permanent (PREFIX-###); their counters (ach_defs task_key). */
const TASK_OF = {
  'ACH-001': 'WIN_DUELS',
  'ACH-002': 'WIN_IN_ROW',
  'ACH-003': 'WIN_ELIMINATION',
  'ACH-004': 'STAY_TOP_2',
  'ACH-005': 'PHOTO_SNAPS',
  'ACH-006': 'WIN_MICRO_CHALLENGES',
  'ACH-007': 'DRIFT_POINTS',
};

/** Read-only plan: the tiers `up` would add, per player. */
async function plan(db) {
  const grants = await db
    .collection(GRANTS)
    .find(
      { kind: 'achievement_tier' },
      { projection: { userId: 1, meta: 1, createdAt: 1 } },
    )
    .toArray();
  const byUser = new Map();
  let unknown = 0;
  for (const g of grants) {
    const task = TASK_OF[g.meta && g.meta.achId];
    const tier = Number(g.meta && g.meta.tier);
    if (!task || !Number.isInteger(tier) || tier < 1) {
      unknown += 1;
      continue;
    }
    const key = String(g.userId);
    if (!byUser.has(key)) byUser.set(key, { userId: g.userId, tiers: [] });
    byUser.get(key).tiers.push({ task, tier, at: g.createdAt || new Date() });
  }
  const docs = await db
    .collection(PROGRESS)
    .find(
      { userId: { $in: [...byUser.values()].map((u) => u.userId) } },
      { projection: { userId: 1, tasks: 1 } },
    )
    .toArray();
  const adds = [];
  for (const doc of docs) {
    const u = byUser.get(String(doc.userId));
    if (!u) continue;
    const missing = u.tiers.filter(
      (t) =>
        !(
          (doc.tasks && doc.tasks[t.task] && doc.tasks[t.task].unlockedTiers) ||
          []
        ).includes(t.tier),
    );
    if (missing.length) adds.push({ _id: doc._id, doc, missing });
  }
  return {
    counts: {
      grants: grants.length,
      unknownGrants: unknown,
      players: byUser.size,
      withoutProgressDoc: byUser.size - docs.length,
      docsToFix: adds.length,
      tiersToAdd: adds.reduce((n, a) => n + a.missing.length, 0),
    },
    adds,
  };
}

module.exports = {
  plan,
  TASK_OF,

  async up(db) {
    const coll = db.collection(PROGRESS);
    const p = await plan(db);
    for (const a of p.adds) {
      const $addToSet = {
        'bf53.addedTiers': { $each: [] },
        'bf53.addedAt': { $each: [] },
      };
      const $set = {};
      for (const t of a.missing) {
        const path = `tasks.${t.task}.unlockedTiers`;
        $addToSet[path] = $addToSet[path] || { $each: [] };
        $addToSet[path].$each.push(t.tier);
        $addToSet['bf53.addedTiers'].$each.push(`${t.task}:${t.tier}`);
        const at = a.doc.tasks && a.doc.tasks[t.task];
        if (!(at && at.unlockedAt && at.unlockedAt[t.tier])) {
          $set[`tasks.${t.task}.unlockedAt.${t.tier}`] = t.at;
          $addToSet['bf53.addedAt'].$each.push(`${t.task}:${t.tier}`);
        }
      }
      const update = { $addToSet };
      if (Object.keys($set).length) update.$set = $set;
      await coll.updateOne({ _id: a._id }, update);
    }
  },

  async down(db) {
    const coll = db.collection(PROGRESS);
    const docs = await coll
      .find({ bf53: { $exists: true } }, { projection: { bf53: 1 } })
      .toArray();
    const split = (entry) => {
      const [task, tier] = String(entry).split(':');
      return { task, tier: Number(tier) };
    };
    for (const doc of docs) {
      const $pull = {};
      const $unset = { bf53: '' };
      for (const { task, tier } of (doc.bf53.addedTiers || []).map(split)) {
        const path = `tasks.${task}.unlockedTiers`;
        $pull[path] = $pull[path] || { $in: [] };
        $pull[path].$in.push(tier);
      }
      for (const { task, tier } of (doc.bf53.addedAt || []).map(split)) {
        $unset[`tasks.${task}.unlockedAt.${tier}`] = '';
      }
      const update = { $unset };
      if (Object.keys($pull).length) update.$pull = $pull;
      await coll.updateOne({ _id: doc._id }, update);
    }
  },
};
