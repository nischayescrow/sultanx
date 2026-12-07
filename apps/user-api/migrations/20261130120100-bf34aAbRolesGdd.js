/**
 * BF34a #15 (Maulik §97; GDD A/B Testing › Governance "Admin roles"): the
 * `ab_roles` default follows the GDD row "Drafts: LIVE_OPS, DESIGN. Low = 1
 * approval (LEAD or DESIGN). Medium = LEAD + DESIGN. High = DESIGN review,
 * then LEAD (Bilkesh) approves. ADMIN can do all."
 *
 * The server seeds `ab_roles` v1 from the code default on first boot, so a
 * database seeded before BF34a still holds the M26 value (ADMIN + LEAD on
 * every action). Only a live value still EQUAL to that M26 default (lists
 * compared as sets) is moved to `NEXT`; a value an ADMIN already changed
 * stays (`plan(db)` says so). Same values as `AB_ROLES_DEFAULTS`
 * (config/keys/ab-roles.schema.ts).
 *
 * Rollout: dev on Maulik's OK (dry run first: `plan(db)`); staging /
 * production run it with the BF34a code at deploy (Nischay). Old servers
 * accept the value (same schema).
 *
 * Adds a new active version and retires the old one. `up` can run twice
 * (the second run changes nothing). `down` deletes the version it added and
 * re-activates the one it retired. Restart the API afterwards (or wait 5
 * minutes) so the Redis copy `config:active:ab_roles` refreshes.
 */
const CONFIG = 'config_entries';
const KEY = 'ab_roles';
const TAG = 'bf34aAbRolesGdd';
const REASON =
  'BF34a #15 (Maulik §97): GDD A/B Governance "Admin roles": drafts LIVE_OPS + DESIGN, approvals LEAD / DESIGN per tier';

const ACTIONS = ['create', 'edit', 'approve', 'ramp'];
const M26 = {
  create: ['ADMIN', 'LEAD'],
  edit: ['ADMIN', 'LEAD'],
  approve: ['ADMIN', 'LEAD'],
  ramp: ['ADMIN', 'LEAD'],
};
const NEXT = {
  create: ['ADMIN', 'LIVE_OPS', 'DESIGN'],
  edit: ['ADMIN', 'LIVE_OPS', 'DESIGN', 'LEAD'],
  approve: ['ADMIN', 'DESIGN', 'LEAD'],
  ramp: ['ADMIN', 'LEAD'],
};

const sameSet = (a, b) =>
  Array.isArray(a) &&
  Array.isArray(b) &&
  a.length === b.length &&
  [...a].sort().join(',') === [...b].sort().join(',');

/** True when the payload is the M26 default (every action, as sets). */
function isM26Default(payload) {
  if (!payload || typeof payload !== 'object') return false;
  if (Object.keys(payload).length !== ACTIONS.length) return false;
  return ACTIONS.every((a) => sameSet(payload[a], M26[a]));
}

/** Read-only plan: the active version and whether `up` replaces it. */
async function plan(db) {
  const active = await db
    .collection(CONFIG)
    .findOne({ key: KEY, status: 'active' });
  const replace = !!active && isM26Default(active.payload);
  return {
    active: active
      ? { version: active.version, payload: active.payload }
      : null,
    replace,
    note: !active
      ? 'no ab_roles row: the server seeds the new code default on boot'
      : replace
        ? 'M26 default → GDD roles'
        : 'live value differs from the M26 default (changed by an ADMIN or already done): kept',
    next: replace ? NEXT : null,
    activeRow: active,
  };
}

module.exports = {
  M26,
  NEXT,
  isM26Default,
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
      { $set: { status: 'active', activatedAt: now, updatedAt: now } },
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
