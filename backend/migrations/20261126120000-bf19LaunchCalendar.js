/**
 * BF19 · Launch calendar config (Maulik §70 item 2; GDD 2026-11-26). One pass
 * for every launch date on the live config (the code defaults seed new
 * databases only):
 *
 * - `season_calendar`: Season 1 = the soft-launch season, Jan 2027, 1 month,
 *   1 test pass; Season 2 = the Ramadan season, Feb – Mar 2027, 2 months,
 *   2 passes; Season 3 = Apr – May 2027 (Battle Pass S1 Rules #2; GTM Launch
 *   Calendar). Seasons listed after these keep their order (re-numbered, back
 *   to back from Jun 2027). A season name already set stays.
 * - `battle_passes` (ADM-40): S1 test pass Jan 2027, BP1 Desert Crown Feb,
 *   BP2 Night Falcon Mar.
 * - `mission_boards`: BP1 Feb, BP2 Mar (the board month gates LEAD approval).
 * - `calendar_windows` (shared live-ops calendar): freeze windows GCC launch
 *   month Feb 1–28 (no Medium/High starts) and Ramadan Feb 8 – Mar 10 (no
 *   economy / pricing tests), Riyadh days, end day included (A/B Testing
 *   Calendar FREEZE rows, Governance #7). Other windows and `ramadan` stay.
 * - `subscriptions.member_rewards` (Subscriptions #7, BF15b key): Season 1
 *   member car CAR-M01; Season 2 month-2 accessory RIM-M01. Rows already set
 *   to another item stay (live-ops changed them).
 *
 * Per changed key a new active version is added (everything else copied from
 * the active version, so Live Ops edits stay) and the old one is retired.
 * Keys already on the target change nothing; `up` can run twice. `down`
 * deletes the versions it added and re-activates the ones it retired.
 * `plan(db)` is read-only (dry run). Restart the API afterwards (or wait
 * 5 minutes) so the Redis copies `config:active:*` refresh.
 */
const CONFIG = 'config_entries';
const TAG = 'bf19LaunchCalendar';
const REASON =
  'BF19 launch calendar (GDD 2026-11-26): Season 1 Jan 2027, Ramadan season Feb–Mar, freeze windows, BP months, member rewards';

const SEASONS = [
  { id: 1, start: '2027-01', months: 1, passes: 1 },
  {
    id: 2,
    start: '2027-02',
    months: 2,
    passes: 2,
    name: { en: 'Ramadan season', ar: null },
  },
  { id: 3, start: '2027-04', months: 2, passes: 2 },
];
const PASS_MONTHS = { S1: '2027-01', BP1: '2027-02', BP2: '2027-03' };
const BOARD_MONTHS = { BP1: '2027-02', BP2: '2027-03' };
/** Riyadh = UTC+3, no DST: 00:00 Riyadh on `day` as an ISO instant. */
function riyadhMidnight(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) - 3 * 3600_000).toISOString();
}
/** Inclusive Riyadh days → [from, to) instants. */
function riyadhDays(first, last) {
  const [y, m, d] = last.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  return { from: riyadhMidnight(first), to: riyadhMidnight(next) };
}
const FREEZES = [
  {
    id: 'gcc_launch_2027',
    label: 'GCC launch month: no Medium/High starts',
    ...riyadhDays('2027-02-01', '2027-02-28'),
    applies_to: 'med_high',
  },
  {
    id: 'ramadan_2027',
    label: 'Ramadan: no economy or pricing tests',
    ...riyadhDays('2027-02-08', '2027-03-10'),
    applies_to: 'economy_pricing',
  },
];
const MEMBER = [
  { season: 1, field: 'car_code', code: 'CAR-M01' },
  { season: 2, field: 'accessory_code', code: 'RIM-M01' },
];

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

/** Next payload per key, or null when the key is already on the target. */
const upgrades = {
  season_calendar(payload) {
    const cur = Array.isArray(payload?.seasons) ? payload.seasons : [];
    const head = SEASONS.map((s, i) => {
      const name = cur[i]?.name ?? s.name;
      const out = {
        id: s.id,
        start: s.start,
        months: s.months,
        passes: s.passes,
      };
      return name ? { ...out, name } : out;
    });
    // Seasons listed after the old Season 2 follow on, back to back.
    let start = addMonths(SEASONS.at(-1).start, SEASONS.at(-1).months);
    const tail = cur.slice(SEASONS.length).map((s, i) => {
      const out = { ...s, id: SEASONS.length + i + 1, start };
      start = addMonths(start, s.months);
      return out;
    });
    const seasons = [...head, ...tail];
    return same(seasons, cur) ? null : { ...payload, seasons };
  },

  battle_passes(payload) {
    const passes = Array.isArray(payload?.passes) ? payload.passes : null;
    if (!passes) return null;
    const next = passes.map((p) =>
      p && PASS_MONTHS[p.id] ? { ...p, month: PASS_MONTHS[p.id] } : p,
    );
    const taken = new Map();
    for (const p of next) {
      if (taken.has(p.month)) {
        throw new Error(
          `BF19 battle_passes: ${p.id} and ${taken.get(p.month)} would share ${p.month}; nothing written`,
        );
      }
      taken.set(p.month, p.id);
    }
    return same(next, passes) ? null : { ...payload, passes: next };
  },

  mission_boards(payload) {
    const passes = Array.isArray(payload?.passes) ? payload.passes : null;
    if (!passes) return null;
    const next = passes.map((p) =>
      p && BOARD_MONTHS[p.pass_id]
        ? { ...p, month: BOARD_MONTHS[p.pass_id] }
        : p,
    );
    return same(next, passes) ? null : { ...payload, passes: next };
  },

  calendar_windows(payload) {
    const cur = Array.isArray(payload?.freeze_windows)
      ? payload.freeze_windows
      : [];
    const next = cur.map((w) => FREEZES.find((f) => f.id === w.id) ?? w);
    for (const f of FREEZES) {
      if (!next.some((w) => w.id === f.id)) next.push(f);
    }
    return same(next, cur)
      ? null
      : { ramadan: payload?.ramadan ?? null, ...payload, freeze_windows: next };
  },

  subscriptions(payload) {
    const cur = Array.isArray(payload?.member_rewards)
      ? payload.member_rewards
      : null;
    if (!cur) return null;
    const next = cur.map((r) => ({ ...r }));
    for (const m of MEMBER) {
      let row = next.find((r) => r.season === m.season);
      if (!row) {
        row = { season: m.season, car_code: null, accessory_code: null };
        next.push(row);
      }
      if (row[m.field] == null) row[m.field] = m.code;
    }
    next.sort((a, b) => a.season - b.season);
    return same(next, cur) ? null : { ...payload, member_rewards: next };
  },
};
const KEYS = Object.keys(upgrades);

/** Read-only plan: per key the active version and what `up` would store. */
async function plan(db) {
  const config = db.collection(CONFIG);
  const out = [];
  for (const key of KEYS) {
    const active = await config.findOne({ key, status: 'active' });
    const next = active ? upgrades[key](active.payload) : null;
    out.push({ key, active, next });
  }
  return out;
}

module.exports = {
  upgrades,
  plan,
  FREEZES,

  async up(db) {
    const config = db.collection(CONFIG);
    const steps = (await plan(db)).filter((s) => s.active && s.next);
    for (const { key, active, next } of steps) {
      const [latest] = await config
        .find({ key })
        .sort({ version: -1 })
        .limit(1)
        .toArray();
      const version = latest.version + 1;
      const now = new Date();
      await config.insertOne({
        key,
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
        { key, version },
        { $set: { status: 'active', activatedAt: now, updatedAt: now } },
      );
    }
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
