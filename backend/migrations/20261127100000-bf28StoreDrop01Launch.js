/**
 * BF28 · Store Design #21 (Ashish §54 #8, §56 #2): Drop 01, the launch
 * line-up (Desert Stallion: CAR-002 / CAR-003 / CAR-004; CAR-001 is the free
 * starter), goes live at soft launch, 1 Jan 2027 00:00 Asia/Riyadh (a
 * Friday); weekly Thursday drops start 7 Jan. The Store Catalog sheet still
 * says 7 Jan; Store Design #21 wins.
 *
 * On the live `store` config: the launch drop (the earliest drop) still at
 * the old catalog default, Thu 7 Jan 2027 8 PM GST, moves to the soft-launch
 * instant. A Drop 01 that live ops already moved stays. The code default
 * (`STORE_DEFAULTS.drops`) seeds new databases only.
 *
 * Deploy with the BF28 code: the old store schema refuses a drop off the
 * Thursday 8 PM GST slot, so old servers log CONFIG_PAYLOAD_INVALID for
 * `store` and serve their defaults until they run the new code.
 *
 * Adds a new active version (everything else copied from the active one,
 * so Live Ops edits stay) and retires the old one. `up` can run twice (the
 * second run changes nothing). `down` deletes the version it added and
 * re-activates the one it retired. `plan(db)` is read-only (dry run).
 * Restart the API afterwards (or wait 5 minutes) so the Redis copy
 * `config:active:store` refreshes.
 */
const CONFIG = 'config_entries';
const KEY = 'store';
const TAG = 'bf28StoreDrop01Launch';
const REASON =
  'BF28 Store Design #21: Drop 01 (launch line-up) live at soft launch, 1 Jan 2027 00:00 Riyadh';

/** 1 Jan 2027 00:00 Asia/Riyadh (UTC+3). */
const SOFT_LAUNCH_AT = '2026-12-31T21:00:00.000Z';
/** The old catalog default: Thu 7 Jan 2027 8 PM GST (UTC+4). */
const OLD_DROP_01_AT = '2027-01-07T16:00:00.000Z';
const LINE_UP = ['CAR-002', 'CAR-003', 'CAR-004'];

/** Next payload, or null when nothing changes. */
function upgrade(payload) {
  const drops = Array.isArray(payload && payload.drops) ? payload.drops : null;
  if (!drops || drops.length === 0) return null;
  const first = drops.reduce((a, b) =>
    Date.parse(b.at) < Date.parse(a.at) ? b : a,
  );
  const lineUp =
    Array.isArray(first.cars) &&
    first.cars.length === LINE_UP.length &&
    LINE_UP.every((c) => first.cars.includes(c));
  if (!lineUp || first.at !== OLD_DROP_01_AT) return null;
  return {
    ...payload,
    drops: drops.map((d) => (d === first ? { ...d, at: SOFT_LAUNCH_AT } : d)),
  };
}

/** Read-only plan: the active version and what `up` would store. */
async function plan(db) {
  const active = await db
    .collection(CONFIG)
    .findOne({ key: KEY, status: 'active' });
  const next = active ? upgrade(active.payload) : null;
  return {
    active: active ? { version: active.version } : null,
    change: next
      ? { drop: 'DROP-01', from: OLD_DROP_01_AT, to: SOFT_LAUNCH_AT }
      : null,
    next,
    activeRow: active,
  };
}

module.exports = {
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
