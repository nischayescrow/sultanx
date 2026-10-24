/** Calendar weeks on the game's server clock (Asia/Riyadh, UTC+3, Monday first). */

const DAY_MS = 86_400_000;
const RIYADH_OFFSET_MS = 3 * 3_600_000;

const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const isMonday = (day: string) =>
  !!day && new Date(`${day}T00:00:00Z`).getUTCDay() === 1;

/** `YYYY-MM-DD` + n days. */
export const addDays = (day: string, n: number) =>
  dayKey(new Date(`${day}T00:00:00Z`).getTime() + n * DAY_MS);

/** Monday of the Riyadh week that holds `at` (the current week by default). */
export const riyadhWeekStart = (at: Date = new Date()) => {
  const local = new Date(at.getTime() + RIYADH_OFFSET_MS);
  const weekday = (local.getUTCDay() + 6) % 7;
  return dayKey(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - weekday * DAY_MS);
};

/** ISO week `YYYY-Www` of a date. */
export const isoWeekOf = (day: string) => {
  const at = new Date(`${day}T00:00:00Z`);
  const weekday = (at.getUTCDay() + 6) % 7;
  const thursday = new Date(at.getTime() + (3 - weekday) * DAY_MS);
  const year = thursday.getUTCFullYear();
  const week = Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / DAY_MS / 7) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
};

/** Monday of an ISO week, or null when there is no such week. */
export const mondayOfIsoWeek = (iso: string) => {
  const m = /^(\d{4})-W(\d{2})$/.exec(iso);
  if (!m) return null;
  const jan4 = new Date(Date.UTC(Number(m[1]), 0, 4));
  const week1 = jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * DAY_MS;
  const monday = dayKey(week1 + (Number(m[2]) - 1) * 7 * DAY_MS);
  return isoWeekOf(monday) === iso ? monday : null;
};
