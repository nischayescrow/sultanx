import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';

dayjs.extend(utc);
dayjs.extend(timezone);

/** Daily reward calendar timezone (matches cron). */
export const DAILY_REWARD_TZ = 'Asia/Riyadh';

/** Start of the calendar day in Asia/Riyadh, as a UTC `Date` instant. */
export function getRiyadhCalendarDayUtc(reference: Date = new Date()): Date {
  return dayjs(reference).tz(DAILY_REWARD_TZ).startOf('day').utc().toDate();
}

/** True when both instants fall on the same calendar day in Asia/Riyadh. */
export function isSameRiyadhCalendarDay(a: Date, b: Date): boolean {
  return (
    getRiyadhCalendarDayUtc(a).getTime() === getRiyadhCalendarDayUtc(b).getTime()
  );
}

/** @deprecated Use {@link isSameRiyadhCalendarDay}; kept for import stability. */
export const isSameUtcCalendarDay = isSameRiyadhCalendarDay;

/** 1-based day index in the active 7-day window; 0 if today is not in the list. */
export function resolveCurrentDayInCycle(
  rewards: { date: Date }[],
  reference: Date = new Date(),
): number {
  const today = getRiyadhCalendarDayUtc(reference);
  const index = rewards.findIndex((rwd) =>
    isSameRiyadhCalendarDay(rwd.date, today),
  );
  return index + 1;
}
