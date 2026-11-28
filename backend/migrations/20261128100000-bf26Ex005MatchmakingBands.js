/**
 * BF26 · EX-005 matchmaking bands (Maulik §89 #2; AB Testing #52, A/B Specs
 * EX-005 row, Ashish 2026-11-28): the control arm A is the GDD baseline, so
 * it becomes the live Lobby Config default for the two queued modes
 * (Drift Duel, Elimination): ±100 MMR at the search start, widening +25 per
 * 30 s, capped at ±400 (then normal bot-fill). Arm B (±150, +50 / 30 s, cap
 * ±400) lives in the `ab` registry, not here.
 *
 * On the live `lobby` config, per queued mode: a field still unset
 * (`mmr_band` null, `mmr_band_widen` / `mmr_band_cap` null or missing,
 * `mmr_band_widen_every_s` missing) gets the arm A value. A value live ops
 * already set stays. The code default (`LOBBY_DEFAULTS`) seeds new databases.
 * The LiveOps lead checks the values in admin before 23 Jan 2027.
 *
 * Rollout: dev on Maulik's OK (dry run first: `plan(db)`); staging /
 * production run it with the BF26 code at deploy (Nischay). Old servers
 * accept the new fields (the lobby schema already had them, nullable).
 *
 * Adds a new active version (everything else copied from the active one,
 * so Live Ops edits stay) and retires the old one. `up` can run twice (the
 * second run changes nothing). `down` deletes the version it added and
 * re-activates the one it retired. `plan(db)` is read-only (dry run).
 * Restart the API afterwards (or wait 5 minutes) so the Redis copy
 * `config:active:lobby` refreshes.
 */
const CONFIG = 'config_entries';
const KEY = 'lobby';
const TAG = 'bf26Ex005MatchmakingBands';
const REASON =
  'BF26 EX-005 (Maulik §89 #2): control arm A = default, ±100 MMR widening +25 / 30 s, cap ±400';

const MODES = ['drift_duel', 'elimination'];
const ARM_A = {
  mmr_band: 100,
  mmr_band_widen: 25,
  mmr_band_widen_every_s: 30,
  mmr_band_cap: 400,
};

const unset = (v) => v === null || v === undefined;

/** Next payload and the changed fields, or null when nothing changes. */
function upgrade(payload) {
  const modes = payload && payload.modes;
  if (!modes || typeof modes !== 'object') return null;
  const changes = [];
  const next = { ...modes };
  for (const code of MODES) {
    const mode = modes[code];
    if (!mode || typeof mode !== 'object') continue;
    const set = {};
    for (const [field, value] of Object.entries(ARM_A)) {
      if (unset(mode[field])) {
        set[field] = value;
        changes.push({
          mode: code,
          field,
          from: mode[field] ?? null,
          to: value,
        });
      }
    }
    if (Object.keys(set).length) next[code] = { ...mode, ...set };
  }
  return changes.length
    ? { payload: { ...payload, modes: next }, changes }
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
  ARM_A,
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
