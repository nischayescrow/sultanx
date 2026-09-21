import { Injectable } from '@nestjs/common';
import { Season } from '../season/schemas/season.schema';

export interface SeasonMissionWindow {
  currentDay: number;
  currentWeek: number;
}

/**
 * Season calendar day/week (1-based) in the season timezone.
 * Day 1 = calendar day of startDate; week 1 = days 1..weekDurationDays.
 */
export function computeSeasonMissionWindow(
  season: Pick<Season, 'startDate' | 'timezone' | 'weekDurationDays' | 'totalWeeks'>,
  now: Date = new Date(),
): SeasonMissionWindow {
  const weekDurationDays = Math.max(1, season.weekDurationDays ?? 7);
  const totalWeeks = Math.max(1, season.totalWeeks ?? 8);
  const maxDay = totalWeeks * weekDurationDays;

  const tz = season.timezone || 'Asia/Riyadh';
  const startMs = startOfDayInTimezone(season.startDate, tz);
  const nowMs = startOfDayInTimezone(now, tz);

  const dayDiff = Math.floor((nowMs - startMs) / 86_400_000);
  let currentDay = dayDiff + 1;
  if (currentDay < 1) currentDay = 1;
  if (currentDay > maxDay) currentDay = maxDay;

  let currentWeek = Math.ceil(currentDay / weekDurationDays);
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
