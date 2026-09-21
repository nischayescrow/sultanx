import { Season } from '../season/schemas/season.schema';

export interface SeasonMissionWindow {
  currentDay: number;
  currentWeek: number;
}

/** Fixed calendar for mission day/week (not stored on Season). */
const MISSION_SEASON_TIMEZONE = 'Asia/Riyadh';
const WEEK_DURATION_DAYS = 7;

/**
 * Season calendar day/week (1-based) in Asia/Riyadh.
 * Day 1 = calendar day of startDate; week 1 = days 1..7.
 * Caps by season.totalWeeks (kept on Season).
 */
export function computeSeasonMissionWindow(
  season: Pick<Season, 'startDate' | 'totalWeeks'>,
  now: Date = new Date(),
): SeasonMissionWindow {
  const totalWeeks = Math.max(1, season.totalWeeks ?? 8);
  const maxDay = totalWeeks * WEEK_DURATION_DAYS;

  const startMs = startOfDayInTimezone(
    season.startDate,
    MISSION_SEASON_TIMEZONE,
  );
  const nowMs = startOfDayInTimezone(now, MISSION_SEASON_TIMEZONE);

  const dayDiff = Math.floor((nowMs - startMs) / 86_400_000);
  let currentDay = dayDiff + 1;
  if (currentDay < 1) currentDay = 1;
  if (currentDay > maxDay) currentDay = maxDay;

  let currentWeek = Math.ceil(currentDay / WEEK_DURATION_DAYS);
  if (currentWeek < 1) currentWeek = 1;
  if (currentWeek > totalWeeks) currentWeek = totalWeeks;

  return { currentDay, currentWeek };
}

/** UTC noon anchor for a calendar day in `timeZone` (DST-safe day diffs). */
function startOfDayInTimezone(date: Date, timeZone: string): number {
  const d = date instanceof Date ? date : new Date(date);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);

  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  const day = Number(parts.find((p) => p.type === 'day')?.value);

  // Noon UTC anchor avoids DST edge flips when comparing calendar days.
  return Date.UTC(year, month - 1, day, 12, 0, 0);
}
