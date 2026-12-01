/**
 * BF34a NEW-7 (Ashish 2026-11-30 #16 / #17, Maulik §98): the A/B payload
 * names follow the A/B Specs. EX-006's variant param
 * `daily_reward.bonus_rc_shape` becomes `daily_calendar.daily_rc`, and the
 * EX-006 registry name becomes "Daily Reward RC split". The arms (values,
 * weights, ids), the exposure point and every other field stay as built.
 *
 * On the live `ab` config: every variant param named in `RENAMES` moves to
 * its new path (a param already under the new path wins), and the EX-006
 * row, when it exists, gets `NAME`. Only the active version is rewritten.
 * Drafts and retired versions stay as stored: the server reads every stored
 * `ab` version through `upgradeStoredAb` (registry), which renames the param
 * the same way, so a Daily Reward week pinned to an older version keeps its
 * arm. The code default (`AB_DEFAULTS`) has no experiments.
 *
 * Rollout: dev on Maulik's OK (dry run first: `plan(db)`); staging /
 * production run it with the BF34a code at deploy (Nischay). Deploy the code
 * first: old servers do not know `daily_calendar.daily_rc` and would serve
 * the registry default (no experiments) for the new version.
 *
 * Adds a new active version (everything else copied from the active one,
 * so Live Ops edits stay) and retires the old one. `up` can run twice (the
 * second run changes nothing). `down` deletes the version it added and
 * re-activates the one it retired. `plan(db)` is read-only (dry run).
 * Restart the API afterwards (or wait 5 minutes) so the Redis copy
 * `config:active:ab` refreshes.
 */
const CONFIG = 'config_entries';
const KEY = 'ab';
const TAG = 'bf34aDailyCalendarRename';
const REASON =
  'BF34a NEW-7 (Ashish #16 / #17, Maulik §98): EX-006 param daily_reward.bonus_rc_shape → daily_calendar.daily_rc; name "Daily Reward RC split"';

const RENAMES = { 'daily_reward.bonus_rc_shape': 'daily_calendar.daily_rc' };
const EX006 = 'EX-006';
const NAME = 'Daily Reward RC split';

/** A variant's params with the renamed paths, and what moved. */
function renameParams(params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return { params, moved: [] };
  }
  const keys = Object.keys(params);
  if (!keys.some((k) => k in RENAMES)) return { params, moved: [] };
  const next = {};
  const moved = [];
  for (const k of keys) {
    const to = RENAMES[k] || k;
    if (to !== k) {
      moved.push({ from: k, to });
      if (to in params) continue;
    }
    next[to] = params[k];
  }
  return { params: next, moved };
}

/** Next payload and the changes, or null when nothing changes. */
function upgrade(payload) {
  const exps = payload && payload.experiments;
  if (!Array.isArray(exps)) return null;
  const changes = [];
  const experiments = exps.map((exp) => {
    if (!exp || typeof exp !== 'object') return exp;
    let next = exp;
    if (Array.isArray(exp.variants)) {
      let any = false;
      const variants = exp.variants.map((v) => {
        const r = renameParams(v && v.params);
        if (!r.moved.length) return v;
        any = true;
        for (const m of r.moved) {
          changes.push({ exp_id: exp.exp_id, variant: v.id, ...m });
        }
        return { ...v, params: r.params };
      });
      if (any) next = { ...next, variants };
    }
    if (exp.exp_id === EX006 && exp.name !== NAME) {
      changes.push({ exp_id: EX006, field: 'name', from: exp.name, to: NAME });
      next = { ...next, name: NAME };
    }
    return next;
  });
  return changes.length
    ? { payload: { ...payload, experiments }, changes }
    : null;
}

/** Read-only plan: the active version and what `up` would store. */
async function plan(db) {
  const active = await db
    .collection(CONFIG)
    .findOne({ key: KEY, status: 'active' });
  const up = active ? upgrade(active.payload) : null;
  return {
    active: active ? { version: active.version } : null,
    changes: up ? up.changes : [],
    next: up ? up.payload : null,
    activeRow: active,
  };
}

module.exports = {
  RENAMES,
  NAME,
  renameParams,
  upgrade,
  plan,

  async up(db) {
    const config = db.collection(CONFIG);
    const { activeRow: active, next } = await plan(db);
    if (!active || !next) return;
    const [latest] = await config
      .find({ key: KEY })
      .sort({ version: -1 })
      .limit(1)
      .toArray();
    const version = latest.version + 1;
    const now = new Date();
    await config.insertOne({
      key: KEY,
      version,
      status: 'draft',
      payload: next,
      createdBy: null,
      activatedBy: null,
      activatedAt: null,
      retiredAt: null,
      reason: REASON,
      approvedBy: null,
      approvedAt: null,
      approvalReason: null,
      migration: TAG,
      previousVersion: active.version,
      createdAt: now,
      updatedAt: now,
    });
    // At most one active version per key (unique partial index).
    await config.updateOne(
      { _id: active._id },
      { $set: { status: 'retired', retiredAt: now, updatedAt: now } },
    );
    await config.updateOne(
      { key: KEY, version },
      {
        $set: {
          status: 'active',
          activatedAt: now,
          updatedAt: now,
        },
      },
    );
  },

  async down(db) {
    const config = db.collection(CONFIG);
    const added = await config.find({ migration: TAG }).toArray();
    for (const row of added) {
      await config.deleteOne({ _id: row._id });
      if (row.status === 'active' && row.previousVersion) {
        await config.updateOne(
          { key: row.key, version: row.previousVersion },
          {
            $set: { status: 'active', retiredAt: null, updatedAt: new Date() },
          },
        );
      }
    }
  },
};
