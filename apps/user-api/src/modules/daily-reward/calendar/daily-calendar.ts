import { isDeepStrictEqual } from 'node:util';
import type {
  DailyLxpBoost,
  DailyRewardConfig,
  DailyRotationItem,
} from '@/modules/config/keys/daily-reward.schema';
import {
  DAY5_RENTAL_DEFAULT_MIN,
  type DailyRental,
  type DailyRewardWeeksConfig,
  type DailyWeekItems,
  isoWeekOf,
  mondayOfIsoWeek,
} from '@/modules/config/keys/daily-reward-weeks.schema';
import { riyadhWeekKey } from '@/modules/clock/clock.util';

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
  /** Day 5: the week's drop-car rental (DR R15); null when no car is set. */
  rental: { car_id: string; minutes: number } | null;
  /** Days 3, 5, 7 change every week (DR R4). */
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

/** Where a week's Day 3/5/7 items come from. */
export type WeekSource = 'launch' | 'live_ops' | 'none';

export interface WeekPlan {
  /** Monday `YYYY-MM-DD` (Asia/Riyadh). */
  week_key: string;
  iso_week: string;
  source: WeekSource;
  /** Launch week 1..n when `source` is `launch`. */
  launch_week: number | null;
  /** Null = no items for this week: the fixed days only (DR R4, MF4). */
  items: DailyWeekItems | null;
  /**
   * BF34a NEW-3 (Ashish 2026-11-30 #7): Day 5 = a rental of this week's
   * Thursday drop car, filled automatically from the `store` drop calendar;
   * live-ops sets only the minutes (the week's `day5.minutes`, else the
   * default). `car_id` null = no drop this week: Day 5 gives nothing (DR R16).
   */
  day5: DailyRental;
}

/** The fields of a `store` drop the Day 5 fill reads. */
export interface DropLike {
  at: string;
  /** First car = the debut car (Store Design #5). */
  cars: readonly string[];
}

/**
 * BF34a NEW-3 · DR R15: the drop car of the Mon–Sun Riyadh week starting
 * `weekKey`: the debut car of the earliest drop that opens in that week
 * (Thursday 8 PM GST; the launch drop opens Fri 1 Jan 2027). Null when no
 * drop opens that week.
 */
export function dropCarOfWeek(
  drops: readonly DropLike[],
  weekKey: string,
): string | null {
  let best: { at: number; car: string } | null = null;
  for (const d of drops) {
    const at = Date.parse(d.at);
    if (!Number.isFinite(at) || !d.cars.length) continue;
    if (riyadhWeekKey(new Date(at)) !== weekKey) continue;
    if (!best || at < best.at) best = { at, car: d.cars[0] };
  }
  return best ? best.car : null;
}

/**
 * Day 3/5/7 items of the Mon–Sun week starting `weekKey` (DR R4, R12). Every
 * week stands alone: a Launch week (used once, in order, from
 * `launch_start`), else the live-ops entry of that ISO week, else none. No
 * loop and no fallback.
 */
export function weekPlanFor(
  weeks: DailyRewardWeeksConfig,
  weekKey: string,
  drops: readonly DropLike[] | null = null,
): WeekPlan {
  const iso_week = isoWeekOf(weekKey);
  const base = { week_key: weekKey, iso_week };
  // NEW-3: with the drop calendar, Day 5's car always comes from it (a stored
  // `car_id` is ignored); without it (old callers, tests) the stored one.
  const fill = (
    items: DailyWeekItems | null,
  ): Omit<WeekPlan, 'week_key' | 'iso_week' | 'source' | 'launch_week'> => {
    const minutes = items?.day5.minutes ?? DAY5_RENTAL_DEFAULT_MIN;
    const car_id = drops
      ? dropCarOfWeek(drops, weekKey)
      : (items?.day5.car_id ?? null);
    const day5 = { car_id, minutes };
    return { items: items ? { ...items, day5 } : null, day5 };
  };
  if (weeks.launch_start) {
    const days = daysBetween(weeks.launch_start, weekKey);
    const index = Math.floor(days / 7);
    if (days >= 0 && index < weeks.launch_weeks.length) {
      const { day3, day5, day7 } = weeks.launch_weeks[index];
      return {
        ...base,
        source: 'launch',
        launch_week: index + 1,
        ...fill({ day3, day5, day7 }),
      };
    }
  }
  const entry = weeks.weeks.find((w) => w.iso_week === iso_week);
  if (entry) {
    const { day3, day5, day7 } = entry;
    return {
      ...base,
      source: 'live_ops',
      launch_week: null,
      ...fill({ day3, day5, day7 }),
    };
  }
  return { ...base, source: 'none', launch_week: null, ...fill(null) };
}

/**
 * Changes in `next` that touch a week that has already started (Monday ≤
 * `currentWeekKey`): its items are set before the week starts (DR R4) and a
 * started week never changes. Empty = allowed.
 */
export function startedWeekChanges(
  next: DailyRewardWeeksConfig,
  current: DailyRewardWeeksConfig,
  currentWeekKey: string,
): string[] {
  const issues: string[] = [];
  const started = (mondayKey: string) => mondayKey <= currentWeekKey;

  const launchStarted =
    current.launch_start !== null && started(current.launch_start);
  if (launchStarted) {
    if (next.launch_start !== current.launch_start) {
      issues.push('launch_start: the Launch weeks have started');
    }
    current.launch_weeks.forEach((week, index) => {
      const monday = addDays(current.launch_start!, index * 7);
      if (
        started(monday) &&
        !isDeepStrictEqual(week, next.launch_weeks[index])
      ) {
        issues.push(
          `launch_weeks.${index}: Launch week ${week.week} has started`,
        );
      }
    });
  } else if (next.launch_start !== null && started(next.launch_start)) {
    issues.push('launch_start: must be a Monday after the current week');
  }

  const before = new Map(current.weeks.map((w) => [w.iso_week, w]));
  const after = new Map(next.weeks.map((w) => [w.iso_week, w]));
  for (const iso of new Set([...before.keys(), ...after.keys()])) {
    const monday = mondayOfIsoWeek(iso);
    if (
      monday &&
      started(monday) &&
      !isDeepStrictEqual(before.get(iso), after.get(iso))
    ) {
      issues.push(`weeks.${iso}: the week has started`);
    }
  }
  return issues;
}

/**
 * The reward of `day`. Days 3/5/7 take the week's item; with no items for
 * the week they are empty and stay LOCKED.
 */
export function rewardFor(
  config: DailyRewardConfig,
  day: CalendarDay,
  items: DailyWeekItems | null,
  /** NEW-3: the week plan's Day 5 (a drop week with no Day 3/7 items still rents the drop car). */
  day5: DailyRental | null = items?.day5 ?? null,
): DayReward {
  const base = {
    day,
    rc: 0,
    lxp_boost: null,
    item: null,
    rental: null,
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
    case 7:
      return {
        ...base,
        rotating: true,
        exclusive: day === 7,
        item: items ? items[`day${day}` as const] : null,
      };
    case 5: {
      const car = day5?.car_id;
      return {
        ...base,
        rotating: true,
        rental: car ? { car_id: car, minutes: day5.minutes } : null,
      };
    }
  }
}

export function hasReward(reward: DayReward): boolean {
  return (
    reward.rc > 0 ||
    reward.lxp_boost !== null ||
    reward.item !== null ||
    reward.rental !== null
  );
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
