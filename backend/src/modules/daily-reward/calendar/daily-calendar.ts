import type {
  DailyLxpBoost,
  DailyRewardConfig,
  DailyRotationItem,
} from '@/modules/config/keys/daily-reward.schema';

/** Calendar day: Monday = 1 … Sunday = 7 (DR KP1). */
export type CalendarDay = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const CALENDAR_DAYS: readonly CalendarDay[] = [1, 2, 3, 4, 5, 6, 7];

/**
 * LOB-03 day states. `AVAILABLE` is today's unclaimed reward (the CLAIM
 * hero); the GDD/UI list names the other four.
 */
export type DayState =
  'CLAIMED' | 'MISSED' | 'AVAILABLE' | 'TOMORROW' | 'LOCKED';

export interface DayReward {
  day: CalendarDay;
  /** Base RC (before the Prosperity Index); 0 when the day has none. */
  rc: number;
  lxp_boost: DailyLxpBoost | null;
  item: DailyRotationItem | null;
  /** Days 3, 5, 7 rotate weekly (DR R4). */
  rotating: boolean;
  /** Day 7 is the week's exclusive (DR R5). */
  exclusive: boolean;
}

const DAY_MS = 86_400_000;

function utcDate(dayKey: string): Date {
  return new Date(`${dayKey}T00:00:00Z`);
}

/** `YYYY-MM-DD` + n calendar days. */
export function addDays(dayKey: string, n: number): string {
  return new Date(utcDate(dayKey).getTime() + n * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/** Whole days from `fromKey` to `toKey` (negative when `toKey` is earlier). */
export function daysBetween(fromKey: string, toKey: string): number {
  return Math.round(
    (utcDate(toKey).getTime() - utcDate(fromKey).getTime()) / DAY_MS,
  );
}

/** Calendar day of `dayKey` inside the week that starts on Monday `weekKey`. */
export function calendarDayOf(dayKey: string, weekKey: string): CalendarDay {
  const offset = daysBetween(weekKey, dayKey);
  if (offset < 0 || offset > 6) {
    throw new Error(`${dayKey} is not in the week of ${weekKey}`);
  }
  return (offset + 1) as CalendarDay;
}

/**
 * Rotation week of the calendar week `weekKey` in a free-running loop of
 * `weeks` weeks (DR R12): n = whole weeks since the anchor Monday + 1, then
 * ((n - 1) % weeks) + 1, so week 8 is followed by week 1. Null without an
 * anchor, before it, or with no rotation data.
 */
export function rotationWeekFor(
  weekKey: string,
  anchor: string | null,
  weeks: number,
): number | null {
  if (!anchor || weeks < 1) return null;
  const days = daysBetween(anchor, weekKey);
  if (days < 0) return null;
  const n = Math.floor(days / 7) + 1;
  return ((n - 1) % weeks) + 1;
}

/**
 * Monday of rotation week `week` in the loop that holds `currentWeekKey`
 * (the first loop while `currentWeekKey` is before the anchor).
 */
export function weekKeyOfRotation(
  anchor: string,
  week: number,
  currentWeekKey: string,
  weeks: number,
): string {
  const current = rotationWeekFor(currentWeekKey, anchor, weeks);
  const loopStart =
    current === null ? anchor : addDays(currentWeekKey, -(current - 1) * 7);
  return addDays(loopStart, (week - 1) * 7);
}

/**
 * The reward of `day`. Rotating days take the item of `rotationWeek`; with
 * no such week (no anchor, or no rotation data) they are empty and stay
 * LOCKED.
 */
export function rewardFor(
  config: DailyRewardConfig,
  day: CalendarDay,
  rotationWeek: number | null,
): DayReward {
  const base = {
    day,
    rc: 0,
    lxp_boost: null,
    item: null,
    rotating: false,
    exclusive: false,
  };
  switch (day) {
    case 1:
    case 2:
    case 4:
    case 6: {
      const fixed = config.days[`day${day}` as const];
      return { ...base, rc: fixed.rc, lxp_boost: fixed.lxp_boost };
    }
    case 3:
    case 5:
    case 7: {
      const week =
        rotationWeek === null ? undefined : config.rotation[rotationWeek - 1];
      return {
        ...base,
        rotating: true,
        exclusive: day === 7,
        item: week ? week[`day${day}` as const] : null,
      };
    }
  }
}

export function hasReward(reward: DayReward): boolean {
  return reward.rc > 0 || reward.lxp_boost !== null || reward.item !== null;
}

/** LOB-03 state of one calendar date for this player. */
export function dayStateOf(input: {
  dayKey: string;
  todayKey: string;
  claimed: boolean;
  hasReward: boolean;
}): DayState {
  if (input.claimed) return 'CLAIMED';
  if (!input.hasReward) return 'LOCKED';
  const diff = daysBetween(input.todayKey, input.dayKey);
  if (diff < 0) return 'MISSED';
  if (diff === 0) return 'AVAILABLE';
  if (diff === 1) return 'TOMORROW';
  return 'LOCKED';
}
