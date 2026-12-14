import dayjs, { Dayjs } from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import type { SeasonDef } from '@/modules/config/keys/season-calendar.schema';

dayjs.extend(utc);
dayjs.extend(timezone);

/**
 * The one server clock zone for every day/week/month/season boundary
 * (Handoff D3, #2). Device time is never used.
 */
export const SERVER_TIME_ZONE = 'Asia/Riyadh';

function inZone(at: Date): Dayjs {
  return dayjs(at).tz(SERVER_TIME_ZONE);
}

/** Calendar day in Asia/Riyadh as `YYYY-MM-DD`. */
export function riyadhDayKey(at: Date): string {
  return inZone(at).format('YYYY-MM-DD');
}

/** BF53 · TC-896: a date for players on the server clock, "10 Dec 2026" (Western digits, Phase 1 English). */
export function riyadhDateText(at: Date): string {
  return inZone(at).format('D MMM YYYY');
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

function monthStart(monthKey: string): Dayjs {
  const { year, month } = parseMonthKey(monthKey);
  return dayjs.tz(
    `${year}-${String(month).padStart(2, '0')}-01 00:00:00`,
    SERVER_TIME_ZONE,
  );
}

/**
 * Season `index` (1-based) of the `season_calendar` list. Past the last listed
 * season the last one's length and pass count repeat.
 */
function seasonDefAt(index: number, seasons: readonly SeasonDef[]): SeasonDef {
  const last = seasons.at(-1);
  if (!last) throw new Error('Season calendar is empty');
  if (index <= seasons.length) return seasons[index - 1];
  const extra = index - seasons.length;
  const start = monthStart(last.start).add(last.months * extra, 'month');
  return {
    id: index,
    start: start.format('YYYY-MM'),
    months: last.months,
    passes: last.passes,
  };
}

/**
 * 1-based season number for `at` on the `season_calendar` list (B8).
 * Returns 0 before the first season.
 */
export function riyadhSeasonIndex(
  at: Date,
  seasons: readonly SeasonDef[],
): number {
  const month = riyadhMonthKey(at);
  const first = seasons[0];
  if (!first) throw new Error('Season calendar is empty');
  if (monthsBetween(first.start, month) < 0) return 0;
  for (const [i, season] of seasons.entries()) {
    if (monthsBetween(season.start, month) < season.months) return i + 1;
  }
  const last = seasons[seasons.length - 1];
  const past = monthsBetween(last.start, month) - last.months;
  return seasons.length + Math.floor(past / last.months) + 1;
}

/** The season definition (id, start, months, passes) containing `at`; null before season 1. */
export function riyadhSeasonAt(
  at: Date,
  seasons: readonly SeasonDef[],
): SeasonDef | null {
  const index = riyadhSeasonIndex(at, seasons);
  return index === 0 ? null : seasonDefAt(index, seasons);
}

/** Start (inclusive) and end (exclusive) instants of season `index` (1-based). */
export function riyadhSeasonBounds(
  index: number,
  seasons: readonly SeasonDef[],
): { start: Date; end: Date } {
  if (!Number.isInteger(index) || index < 1) {
    throw new Error(`Invalid season index ${index}`);
  }
  const season = seasonDefAt(index, seasons);
  const start = monthStart(season.start);
  const end = start.add(season.months, 'month');
  return { start: start.toDate(), end: end.toDate() };
}
