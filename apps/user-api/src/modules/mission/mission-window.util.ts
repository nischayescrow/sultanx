import { Season } from '../season/schemas/season.schema';
import { MissionProgressStatus } from './types/mission.type';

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

/** Riyadh is UTC+3 all year (no DST). */
const RIYADH_OFFSET_MS = 3 * 3_600_000;

/** Calendar date (y, m, d) of `date` in Asia/Riyadh. */
function riyadhDate(date: Date): { y: number; m: number; d: number } {
  const local = new Date(date.getTime() + RIYADH_OFFSET_MS);
  return {
    y: local.getUTCFullYear(),
    m: local.getUTCMonth(),
    d: local.getUTCDate(),
  };
}

/**
 * M14 (PRG-12 'NEW MISSIONS IN …'): next daily reset (Riyadh midnight) and
 * the end of the current mission week (season day 1 + 7 × week, Riyadh).
 */
export function nextMissionResets(
  season: Pick<Season, 'startDate' | 'totalWeeks'>,
  now: Date = new Date(),
): { daily: Date; weekly: Date } {
  const today = riyadhDate(now);
  const daily = new Date(
    Date.UTC(today.y, today.m, today.d + 1) - RIYADH_OFFSET_MS,
  );
  const { currentWeek } = computeSeasonMissionWindow(season, now);
  const start = riyadhDate(new Date(season.startDate));
  const weekly = new Date(
    Date.UTC(start.y, start.m, start.d + currentWeek * WEEK_DURATION_DAYS) -
      RIYADH_OFFSET_MS,
  );
  return { daily, weekly: weekly < daily ? daily : weekly };
}

/**
 * Status to store for one mission after a day/week sync.
 * Null means this row must be left untouched.
 * COMPLETED and CLAIMED stay as they are while the mission is in the window.
 * An expired or locked row that re-enters the window becomes COMPLETED when
 * its count is already at the target, otherwise ACTIVE.
 */
export function nextMissionWindowStatus(args: {
  status: MissionProgressStatus;
  count: number;
  target: number;
  inWindow: boolean;
}): MissionProgressStatus | null {
  const { status, count, target, inWindow } = args;
  if (status === MissionProgressStatus.CLAIMED) {
    return null;
  }

  if (inWindow) {
    if (status === MissionProgressStatus.COMPLETED) {
      return null;
    }
    if (
      status === MissionProgressStatus.LOCKED ||
      status === MissionProgressStatus.EXPIRED
    ) {
      if (count >= target) {
        return MissionProgressStatus.COMPLETED;
      }
      return MissionProgressStatus.ACTIVE;
    }
    return null;
  }

  if (
    status === MissionProgressStatus.ACTIVE ||
    status === MissionProgressStatus.COMPLETED
  ) {
    return MissionProgressStatus.EXPIRED;
  }
  return null;
}

/** Statuses a window write may replace. CLAIMED is never included. */
export function windowStatusGuard(
  next: MissionProgressStatus,
): MissionProgressStatus[] {
  if (next === MissionProgressStatus.COMPLETED) {
    return [
      MissionProgressStatus.ACTIVE,
      MissionProgressStatus.LOCKED,
      MissionProgressStatus.EXPIRED,
    ];
  }
  if (next === MissionProgressStatus.ACTIVE) {
    return [MissionProgressStatus.LOCKED, MissionProgressStatus.EXPIRED];
  }
  return [MissionProgressStatus.ACTIVE, MissionProgressStatus.COMPLETED];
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
