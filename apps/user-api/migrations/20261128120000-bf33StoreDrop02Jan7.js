/**
 * BF33 · Drop 02 on Thu 7 Jan 2027 (Ashish §57 #1; Content Plan › Year-1
 * Drop Calendar W2; Store Catalog › Cars CAR-005 Release = 07 Jan 2027;
 * Store Design #21). Runs after `20261127100000-bf28StoreDrop01Launch`.
 *
 * Drop 01 (the launch line-up) goes live at soft launch, Fri 1 Jan 2027;
 * weekly Thursday drops start 7 Jan with Drop 02 = CAR-005 Stallion Gold
 * (Legendary, 6,000 RG). Before BF33 the config held Drop 02 on Thu 14 Jan
 * and Drop 01 ran until then.
 *
 * On the live `store` config: the drop that holds CAR-005, still on its old
 * GST date 2027-01-14, moves 7 days earlier to 2027-01-07. Only the DATE
 * moves: the time of day stays as stored (8 PM GST = `drop_hour_gst`;
 * EX-011, BF26, changes the hour per country by drop id, not here). A drop
 * live ops already moved stays. Refused (no change) when another drop
 * already opens on 7 Jan. The 14 / 21 / 28 Jan drops are new themes not
 * authored yet: not added (a drop needs at least one car).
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
const TAG = 'bf33StoreDrop02Jan7';
const REASON =
  'BF33 Content Plan Year-1 Drop Calendar W2: Drop 02 Stallion Gold (CAR-005) live Thu 7 Jan 2027 8 PM GST';

const CAR = 'CAR-005';
const GST_OFFSET_MS = 4 * 3_600_000;
const DAY_MS = 86_400_000;
const OLD_DAY = '2027-01-14';
const NEW_DAY = '2027-01-07';

/** The GST calendar day (`YYYY-MM-DD`) of an instant. */
const gstDay = (iso) =>
  new Date(Date.parse(iso) + GST_OFFSET_MS).toISOString().slice(0, 10);

/**
 * What `up` would change: `{ next, change }`, or `{ next: null, why }` when
 * nothing changes.
 */
function upgrade(payload) {
  const drops = Array.isArray(payload && payload.drops) ? payload.drops : null;
  if (!drops || drops.length === 0) return { next: null, why: 'no drops' };
  const drop02 = drops.find(
    (d) => Array.isArray(d.cars) && d.cars.includes(CAR),
  );
  if (!drop02) return { next: null, why: `no drop holds ${CAR}` };
  const day = gstDay(drop02.at);
  if (day === NEW_DAY) return { next: null, why: 'already on 7 Jan' };
  if (day !== OLD_DAY) {
    return { next: null, why: `moved by live ops (${drop02.at}): kept` };
  }
  const clash = drops.find((d) => d !== drop02 && gstDay(d.at) === NEW_DAY);
  if (clash) {
    return { next: null, why: `${clash.id} already opens on 7 Jan: kept` };
  }
  const at = new Date(Date.parse(drop02.at) - 7 * DAY_MS).toISOString();
  return {
    next: {
      ...payload,
      drops: drops.map((d) => (d === drop02 ? { ...d, at } : d)),
    },
    change: { drop: drop02.id, car: CAR, from: drop02.at, to: at },
  };
}

/** Read-only plan: the active version and what `up` would store. */
async function plan(db) {
  const active = await db
    .collection(CONFIG)
    .findOne({ key: KEY, status: 'active' });
  const res = active
    ? upgrade(active.payload)
    : { next: null, why: 'no active store config (the API seeds defaults)' };
  return {
    active: active ? { version: active.version } : null,
    change: res.next ? res.change : null,
    why: res.next ? null : res.why,
    next: res.next,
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
