/**
 * MF4 · Daily Reward independent weeks (Daily_Reward R2–R5, R12–R15; GDD
 * syncs of 2026-10-23 and 2026-10-24). Moves the data off M04's 8-week loop:
 * - `daily_reward`: a new active version with the 2026-10-24 fixed days
 *   (Day 1 150 RC, Day 2 2× LXP 2 h, Day 4 200 RC, Day 6 2× LXP 4 h, one
 *   reward per day) and no `rotation_anchor` / `rotation`; `legacy_bumper`
 *   kept.
 * - `daily_reward_weeks` (new key): version 1 = the Weekly Items sheet
 *   (Launch weeks 1–8: Day 3 and Day 7 items, Day 5 drop-car rental with no
 *   car yet and 30 min), `launch_start` = the old anchor, no live-ops weeks.
 *   Skipped when the key already has an entry (the API seeds the same
 *   defaults on boot).
 * - `daily_reward_claims`: `rotationWeek` → `launchWeek`, `isoWeek` from
 *   `weekKey`, and the unique `item.grantKey` index (a Day 7 exclusive is
 *   granted once per player).
 *
 * `up` can run twice. `down` deletes what this migration added and
 * re-activates the `daily_reward` version it retired. Restart the API
 * afterwards (or wait 5 minutes) so the Redis copy `config:active:<key>` is
 * refreshed.
 */
const CONFIG = 'config_entries';
const CLAIMS = 'daily_reward_claims';
const TAG = 'mf4';
const GRANT_KEY_INDEX = 'item.grantKey_1_unique';
const DAY_MS = 86400000;

/** Daily_Reward Weekly Calendar (GDD 2026-10-24). */
const DAYS = {
  day1: { rc: 150, lxp_boost: null },
  day2: { rc: 0, lxp_boost: { multiplier: 2, duration_s: 7200 } },
  day4: { rc: 200, lxp_boost: null },
  day6: { rc: 0, lxp_boost: { multiplier: 2, duration_s: 14400 } },
};

const item = (item_id, en) => ({
  item_id,
  name: { en, ar: null },
  asset_ref: null,
});
const rental = () => ({ car_id: null, minutes: 30 });

/** Daily_Reward sheet Weekly Items (GDD 2026-10-24): Day 3, Day 7; Day 5 = rental. */
const LAUNCH_WEEKS = [
  [
    'TRL-020',
    'Amber Haze Drift Trail',
    'TRL-021',
    'Royal Serpent Gold Drift Trail',
  ],
  [
    'UGL-013',
    'Electric Gold Neon Underglow',
    'DEC-021',
    'Al Buraq Decal (Animated, Epic)',
  ],
  [
    'TRL-022',
    'Royal Blue Drift Trail (tire smoke)',
    'UGL-014',
    'Gold Dust Neon Underglow',
  ],
  [
    'DEC-022',
    'Sand Dune Decal (Rare)',
    'PDC-012',
    'Sultan Seal Engraved Plate Deco',
  ],
  ['TRL-036', 'Night Haze Drift Trail', 'TRL-037', 'Midnight Gold Drift Trail'],
  [
    'UGL-021',
    'Electric Violet Neon Underglow',
    'DEC-033',
    'Falcon of the Night Decal (Animated, Epic)',
  ],
  [
    'TRL-038',
    'Silver Smoke Drift Trail (tire smoke)',
    'UGL-022',
    'Moon Dust Neon Underglow',
  ],
  [
    'DEC-034',
    'City Lights Decal (Rare)',
    'PDC-019',
    'Falcon Seal Engraved Plate Deco',
  ],
].map(([d3, n3, d7, n7], i) => ({
  week: i + 1,
  day3: item(d3, n3),
  day5: rental(),
  day7: item(d7, n7),
}));

/** ISO week `YYYY-Www` of a `YYYY-MM-DD` date. */
function isoWeekOf(dayKey) {
  const at = new Date(`${dayKey}T00:00:00Z`);
  const weekday = (at.getUTCDay() + 6) % 7;
  const thursday = new Date(at.getTime() + (3 - weekday) * DAY_MS);
  const year = thursday.getUTCFullYear();
  const week =
    Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / DAY_MS / 7) + 1;
  return `${year}-W${String(week).padStart(2, '0')}`;
}

function entry(key, version, payload, reason, extra = {}) {
  const now = new Date();
  return {
    key,
    version,
    status: 'active',
    payload,
    createdBy: null,
    activatedBy: null,
    activatedAt: now,
    retiredAt: null,
    reason,
    approvedBy: null,
    approvedAt: null,
    approvalReason: null,
    migration: TAG,
    createdAt: now,
    updatedAt: now,
    ...extra,
  };
}

module.exports = {
  async up(db) {
    const config = db.collection(CONFIG);
    const active = await config.findOne({
      key: 'daily_reward',
      status: 'active',
    });
    const old = active?.payload ?? null;

    // 1. daily_reward_weeks v1 (Weekly Items sheet).
    const hasWeeks = await config.findOne({ key: 'daily_reward_weeks' });
    if (!hasWeeks) {
      await config.insertOne(
        entry(
          'daily_reward_weeks',
          1,
          {
            launch_start: old?.rotation_anchor ?? null,
            launch_weeks: LAUNCH_WEEKS,
            weeks: [],
          },
          'MF4: Launch weeks 1–8 used once; Day 5 = drop-car rental',
        ),
      );
    }

    // 2. daily_reward: the 2026-10-24 fixed days, no loop fields.
    const next = old
      ? { days: DAYS, legacy_bumper: old.legacy_bumper !== false }
      : null;
    if (old && JSON.stringify(old) !== JSON.stringify(next)) {
      const [latest] = await config
        .find({ key: 'daily_reward' })
        .sort({ version: -1 })
        .limit(1)
        .toArray();
      const version = latest.version + 1;
      await config.insertOne(
        entry(
          'daily_reward',
          version,
          next,
          'MF4: GDD 2026-10-24 fixed days; weekly items moved to daily_reward_weeks',
          {
            status: 'draft',
            activatedAt: null,
            previousVersion: active.version,
          },
        ),
      );
      const now = new Date();
      // At most one active version per key (unique partial index).
      await config.updateOne(
        { _id: active._id },
        { $set: { status: 'retired', retiredAt: now, updatedAt: now } },
      );
      await config.updateOne(
        { key: 'daily_reward', version },
        { $set: { status: 'active', activatedAt: now, updatedAt: now } },
      );
    }

    // 3. Claim rows.
    const claims = db.collection(CLAIMS);
    const rows = await claims
      .find(
        {
          $or: [
            { rotationWeek: { $exists: true } },
            { isoWeek: { $exists: false } },
          ],
        },
        { projection: { weekKey: 1, rotationWeek: 1 } },
      )
      .toArray();
    if (rows.length > 0) {
      await claims.bulkWrite(
        rows.map((row) => ({
          updateOne: {
            filter: { _id: row._id },
            update: {
              $set: {
                isoWeek: row.weekKey ? isoWeekOf(row.weekKey) : null,
                launchWeek: row.rotationWeek ?? null,
              },
              $unset: { rotationWeek: '' },
            },
          },
        })),
      );
    }
    await claims.createIndex(
      { 'item.grantKey': 1 },
      {
        unique: true,
        name: GRANT_KEY_INDEX,
        partialFilterExpression: { 'item.grantKey': { $type: 'string' } },
      },
    );
  },

  async down(db) {
    const config = db.collection(CONFIG);
    const added = await config.findOne({ key: 'daily_reward', migration: TAG });
    if (added) {
      await config.deleteOne({ _id: added._id });
      if (added.status === 'active' && added.previousVersion) {
        const now = new Date();
        await config.updateOne(
          { key: 'daily_reward', version: added.previousVersion },
          { $set: { status: 'active', retiredAt: null, updatedAt: now } },
        );
      }
    }
    await config.deleteMany({ key: 'daily_reward_weeks', migration: TAG });

    const claims = db.collection(CLAIMS);
    const rows = await claims
      .find(
        { launchWeek: { $exists: true } },
        { projection: { launchWeek: 1 } },
      )
      .toArray();
    if (rows.length > 0) {
      await claims.bulkWrite(
        rows.map((row) => ({
          updateOne: {
            filter: { _id: row._id },
            update: {
              $set: { rotationWeek: row.launchWeek ?? null },
              $unset: { launchWeek: '', isoWeek: '' },
            },
          },
        })),
      );
    }
    const indexes = await claims.indexes();
    if (indexes.some((i) => i.name === GRANT_KEY_INDEX)) {
      await claims.dropIndex(GRANT_KEY_INDEX);
    }
  },
};
