// Copied from DriftGame backend/src/modules/clock/clock.util.ts by `npm run config:sync`. Do not edit here.
/* eslint-disable */
import dayjs, { Dayjs } from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';

dayjs.extend(utc);
dayjs.extend(timezone);

/**
 * The one server clock zone for every day/week/month/season boundary
 * (Handoff D3, #2). Device time is never used.
 */
export const SERVER_TIME_ZONE = 'Asia/Riyadh';

const MONTHS_PER_SEASON = 2;

function inZone(at: Date): Dayjs {
  return dayjs(at).tz(SERVER_TIME_ZONE);
}

/** Calendar day in Asia/Riyadh as `YYYY-MM-DD`. */
export function riyadhDayKey(at: Date): string {
  return inZone(at).format('YYYY-MM-DD');
}

/** Calendar month in Asia/Riyadh as `YYYY-MM`. */
export function riyadhMonthKey(at: Date): string {
  return inZone(at).format('YYYY-MM');
}

/** Start of the Asia/Riyadh calendar day containing `at`, as a UTC instant. */
export function riyadhStartOfDay(at: Date): Date {
  return inZone(at).startOf('day').toDate();
}

/** Start of the next Asia/Riyadh calendar day after `at`, as a UTC instant. */
export function riyadhStartOfNextDay(at: Date): Date {
  return inZone(at).startOf('day').add(1, 'day').toDate();
}

/** Monday 00:00 Asia/Riyadh of the week containing `at`, as a UTC instant. */
export function riyadhStartOfWeek(at: Date): Date {
  const local = inZone(at).startOf('day');
  const daysSinceMonday = (local.day() + 6) % 7;
  return local.subtract(daysSinceMonday, 'day').toDate();
}

/** Week key = the Monday that starts the Asia/Riyadh week, as `YYYY-MM-DD`. */
export function riyadhWeekKey(at: Date): string {
  return riyadhDayKey(riyadhStartOfWeek(at));
}

/** First day of the Asia/Riyadh calendar month containing `at`, as a UTC instant. */
export function riyadhStartOfMonth(at: Date): Date {
  return inZone(at).startOf('month').toDate();
}

/** First day of the next Asia/Riyadh calendar month, as a UTC instant. */
export function riyadhStartOfNextMonth(at: Date): Date {
  return inZone(at).startOf('month').add(1, 'month').toDate();
}

function parseMonthKey(monthKey: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) {
    throw new Error(`Invalid month key "${monthKey}" (expected YYYY-MM)`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new Error(`Invalid month key "${monthKey}" (month out of range)`);
  }
  return { year, month };
}

/** Whole calendar months from `fromMonthKey` to `toMonthKey` (can be negative). */
export function monthsBetween(
  fromMonthKey: string,
  toMonthKey: string,
): number {
  const from = parseMonthKey(fromMonthKey);
  const to = parseMonthKey(toMonthKey);
  return (to.year - from.year) * 12 + (to.month - from.month);
}

/**
 * 1-based season number for `at`, where season 1 starts on the first day of
 * `firstSeasonMonthKey` (Asia/Riyadh) and every season is 2 calendar months.
 * Returns 0 before the first season.
 */
export function riyadhSeasonIndex(
  at: Date,
  firstSeasonMonthKey: string,
): number {
  const offset = monthsBetween(firstSeasonMonthKey, riyadhMonthKey(at));
  if (offset < 0) return 0;
  return Math.floor(offset / MONTHS_PER_SEASON) + 1;
}

/** Start (inclusive) and end (exclusive) instants of season `index` (1-based). */
export function riyadhSeasonBounds(
  index: number,
  firstSeasonMonthKey: string,
): { start: Date; end: Date } {
  if (!Number.isInteger(index) || index < 1) {
    throw new Error(`Invalid season index ${index}`);
  }
  const { year, month } = parseMonthKey(firstSeasonMonthKey);
  const first = dayjs.tz(
    `${year}-${String(month).padStart(2, '0')}-01 00:00:00`,
    SERVER_TIME_ZONE,
  );
  const start = first.add((index - 1) * MONTHS_PER_SEASON, 'month');
  const end = start.add(MONTHS_PER_SEASON, 'month');
  return { start: start.toDate(), end: end.toDate() };
}
