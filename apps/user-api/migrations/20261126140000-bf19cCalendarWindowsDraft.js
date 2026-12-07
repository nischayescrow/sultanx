/**
 * BF19 · `calendar_windows` launch dates as a DRAFT (Maulik §72, §75.5, §75.8).
 *
 * The shared live-ops calendar never goes live through a migration: this adds
 * one draft version, and an ADMIN activates it in admin with a reason
 * (audited; GDD Guardrail Config "edit = Admin + reason"). Every environment
 * gets the same draft.
 *
 * The draft is the active payload plus:
 * - freeze windows (Riyadh days, end day included; A/B Testing Calendar
 *   FREEZE rows, Governance #7): GCC launch month 2027-02-01…02-28
 *   (`med_high`: no Medium/High starts) and Ramadan 2027-02-08…03-10
 *   (`economy_pricing`: no economy or pricing tests). Same id = replaced;
 *   other windows stay.
 * - `ramadan`: only the dates 2027-02-08…03-10 (§75.5), `geos: []` (the
 *   server stores no country yet; who gets the window stays with
 *   Notifications SG-14). A `ramadan` already set stays (Live Ops).
 *
 * Nothing is added when the active version already has these values, or a
 * draft with exactly this payload is waiting. With no `calendar_windows`
 * entry at all (migrations before the first API start), it first writes
 * version 1 = the empty registry seed (active), then the draft.
 *
 * `plan(db)` is read-only (dry run). `down` deletes the rows it added.
 */
const CONFIG = 'config_entries';
const KEY = 'calendar_windows';
const TAG = 'bf19cCalendarWindowsDraft';
const REASON =
  'BF19 launch calendar draft (GDD 2026-11-26): GCC launch month + Ramadan freezes, Ramadan dates';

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

const RAMADAN = riyadhDays('2027-02-08', '2027-03-10');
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
    ...RAMADAN,
    applies_to: 'economy_pricing',
  },
];
const EMPTY = { ramadan: null, freeze_windows: [] };

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The launch-calendar payload built on `payload` (Live Ops edits kept). */
function target(payload) {
  const cur = Array.isArray(payload?.freeze_windows)
    ? payload.freeze_windows
    : [];
  const freeze_windows = cur.map(
    (w) => FREEZES.find((f) => f.id === w.id) ?? w,
  );
  for (const f of FREEZES) {
    if (!freeze_windows.some((w) => w.id === f.id)) freeze_windows.push(f);
  }
  return {
    ...(payload ?? EMPTY),
    ramadan: payload?.ramadan ?? { ...RAMADAN, geos: [] },
    freeze_windows,
  };
}

/** Read-only plan: what `up` would write. */
async function plan(db) {
  const rows = await db.collection(CONFIG).find({ key: KEY }).toArray();
  const active = rows.find((r) => r.status === 'active') ?? null;
  const base = active ? active.payload : EMPTY;
  const next = target(base);
  const waiting = rows.find(
    (r) => r.status === 'draft' && same(r.payload, next),
  );
  let action = 'draft';
  if (same(next, base)) action = 'none: already active';
  else if (waiting) action = `none: draft v${waiting.version} waiting`;
  const latest = rows.reduce((m, r) => Math.max(m, r.version), 0);
  return {
    key: KEY,
    active,
    next,
    action,
    seed: rows.length === 0,
    draftVersion: latest === 0 ? 2 : latest + 1,
  };
}

module.exports = {
  target,
  plan,
  FREEZES,
  RAMADAN,

  async up(db) {
    const p = await plan(db);
    if (p.action !== 'draft') return;
    const config = db.collection(CONFIG);
    const now = new Date();
    const row = {
      key: KEY,
      createdBy: null,
      activatedBy: null,
      retiredAt: null,
      approvedBy: null,
      approvedAt: null,
      approvalReason: null,
      migration: TAG,
      createdAt: now,
      updatedAt: now,
    };
    if (p.seed) {
      await config.insertOne({
        ...row,
        version: 1,
        status: 'active',
        payload: EMPTY,
        activatedAt: now,
        reason: 'seed: registry default',
      });
    }
    await config.insertOne({
      ...row,
      version: p.draftVersion,
      status: 'draft',
      payload: p.next,
      activatedAt: null,
      reason: REASON,
      previousVersion: p.active ? p.active.version : 1,
    });
  },

  async down(db) {
    const config = db.collection(CONFIG);
    const added = await config.find({ key: KEY, migration: TAG }).toArray();
    for (const row of added) {
      if (row.status !== 'draft' && row.version !== 1) {
        throw new Error(
          `${TAG} down: v${row.version} is ${row.status} (activated in admin); retire it in admin first`,
        );
      }
    }
    for (const row of added) await config.deleteOne({ _id: row._id });
  },
};
