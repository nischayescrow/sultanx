/**
 * BF21 · Ramadan-season row in the admin `seasons` collection (Maulik §95
 * item 24). Missions read `seasons`; rank reads `season_calendar`, whose
 * Season 2 is the 2-month Ramadan season, 1 Feb – 31 Mar 2027 (Asia/Riyadh).
 * Without this row missions have no current season from 1 Feb 2027.
 *
 * Inserts seasonId 2 "Ramadan season", start 2027-02-01 00:00 Riyadh, end
 * 2027-03-31 23:59:59 Riyadh, 8 weeks, active. An active future row is safe:
 * `SeasonService.currentSeason` only returns a season whose start day has
 * come (BF21). Nothing changes when seasonId 2 already exists (an admin
 * made it; the start-up check logs any start / end mismatch with
 * `season_calendar`). Other rows (e.g. Season 1) are never touched.
 *
 * `up` can run twice (the second run changes nothing). `down` deletes only
 * the row this migration added. `plan(db)` is read-only (dry run). Restart
 * the API afterwards so the Redis copy `season:list:active` refreshes.
 * Run on dev, staging and production before 1 Feb 2027.
 */
const COLLECTION = 'seasons';
const TAG = 'bf21RamadanSeasonRow';

const RAMADAN = {
  seasonId: 2,
  name: { en: 'Ramadan season', ar: null },
  // 00:00 Asia/Riyadh (UTC+3) on 1 Feb; 23:59:59 Riyadh on 31 Mar.
  startDate: new Date('2027-01-31T21:00:00.000Z'),
  endDate: new Date('2027-03-31T20:59:59.000Z'),
  totalWeeks: 8,
  isActive: true,
};

/** Read-only plan: `{ insert: row | null, why, existing }`. */
async function plan(db) {
  const existing = await db
    .collection(COLLECTION)
    .findOne({ seasonId: RAMADAN.seasonId });
  if (existing) {
    return {
      insert: null,
      why: `seasonId ${RAMADAN.seasonId} already exists: kept`,
      existing: {
        seasonId: existing.seasonId,
        name: existing.name,
        startDate: existing.startDate,
        endDate: existing.endDate,
        isActive: existing.isActive,
      },
    };
  }
  return { insert: { ...RAMADAN }, why: null, existing: null };
}

module.exports = {
  TAG,
  RAMADAN,
  plan,

  async up(db) {
    const { insert } = await plan(db);
    if (!insert) return;
    const now = new Date();
    await db
      .collection(COLLECTION)
      .insertOne({ ...insert, migration: TAG, createdAt: now, updatedAt: now });
  },

  async down(db) {
    await db
      .collection(COLLECTION)
      .deleteOne({ seasonId: RAMADAN.seasonId, migration: TAG });
  },
};
