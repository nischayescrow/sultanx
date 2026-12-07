import * as z from 'zod';
import {
  type DailyRotationItem,
  isMondayKey,
  rotationItemSchema,
} from './daily-reward.schema';

/** Calendar date `YYYY-MM-DD` (Asia/Riyadh day key). */
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** ISO 8601 week `YYYY-Www` (weeks start on Monday). */
const ISO_WEEK = /^(\d{4})-W(\d{2})$/;

const DAY_MS = 86_400_000;

/** ISO week `YYYY-Www` of a calendar date. */
export function isoWeekOf(dayKey: string): string {
  const at = new Date(`${dayKey}T00:00:00Z`);
  const weekday = (at.getUTCDay() + 6) % 7; // Monday = 0
  const thursday = new Date(at.getTime() + (3 - weekday) * DAY_MS);
  const year = thursday.getUTCFullYear();
  const week =
    Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / DAY_MS / 7) + 1;
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** Monday `YYYY-MM-DD` of an ISO week, or null when the week does not exist. */
export function mondayOfIsoWeek(isoWeek: string): string | null {
  const match = ISO_WEEK.exec(isoWeek);
  if (!match) return null;
  const year = Number(match[1]);
  const week = Number(match[2]);
  if (week < 1 || week > 53) return null;
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const week1 = jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * DAY_MS;
  const monday = new Date(week1 + (week - 1) * 7 * DAY_MS)
    .toISOString()
    .slice(0, 10);
  // Week 53 exists only in long years.
  return isoWeekOf(monday) === isoWeek ? monday : null;
}

/** Catalog car id of the week's Thursday drop car (Categories: CAR-###). */
export const CAR_ID = /^CAR-\d{3}$/;

/** Default Day 5 rental length (DR R15, Car Trial & Rental R12). */
export const DAY5_RENTAL_DEFAULT_MIN = 30;

/**
 * Day 5: a free rental of this week's Thursday drop car, any rarity (DR R15,
 * Car Trial & Rental R12). The timer starts on first drive; the rental must
 * be used before the Monday reset (rental system, M17).
 *
 * BF34a NEW-3 (Ashish 2026-11-30 #7): the car is filled automatically from
 * that week's Thursday drop in the `store` key (`weekPlanFor` with the drop
 * calendar); live-ops sets only `minutes`. A stored `car_id` is kept for old
 * payloads but no longer read by the game.
 */
const rentalSchema = z.strictObject({
  car_id: z.string().regex(CAR_ID, 'expected CAR-###').nullable(),
  minutes: z
    .number()
    .int()
    .min(1)
    .max(7 * 24 * 60),
});

/** One reward per day (DR R13): Day 3 cosmetic, Day 5 rental, Day 7 exclusive. */
const weekItemsShape = {
  /** Common or Uncommon recolour from the Season Theme Kit (DR R14). */
  day3: rotationItemSchema,
  day5: rentalSchema,
  /** The week's exclusive, Rare max (Epic in cultural weeks): never sold, never given again (DR R5, R12). */
  day7: rotationItemSchema,
};

/** One authored Launch week (Weekly Items sheet). */
const launchWeekSchema = z.strictObject({
  week: z.number().int().min(1),
  ...weekItemsShape,
});

/** Live-ops items of one Mon–Sun week (DR R4), keyed by ISO week. */
const liveWeekSchema = z.strictObject({
  iso_week: z
    .string()
    .regex(ISO_WEEK, 'expected YYYY-Www')
    .refine((w) => mondayOfIsoWeek(w) !== null, 'no such ISO week'),
  ...weekItemsShape,
});

const ITEM_DAYS = ['day3', 'day7'] as const;

/**
 * `daily_reward_weeks` key: the Day 3 cosmetic, Day 5 drop-car rental and
 * Day 7 exclusive of each Mon–Sun week (Daily_Reward R4, R12–R15; MF4).
 * Every week stands alone: no loop, no tie to Battle Pass months or seasons.
 *
 * - `launch_start`: the Monday of Launch week 1; null until live-ops sets it.
 * - `launch_weeks`: the authored Launch weeks (Weekly Items sheet), used
 *   once, in order, from `launch_start`.
 * - `weeks`: live-ops items per ISO week, set before that week starts.
 *
 * A week with neither gives the fixed days only (the admin flags it). A Day 7
 * exclusive may appear once in the whole key. Weeks that have started are
 * frozen (server guard in `DailyCalendarService`).
 */
export const dailyRewardWeeksSchema = z
  .strictObject({
    launch_start: z
      .string()
      .regex(DAY_KEY, 'expected YYYY-MM-DD')
      .refine(isMondayKey, 'launch_start must be a Monday')
      .nullable(),
    launch_weeks: z.array(launchWeekSchema).max(52),
    weeks: z.array(liveWeekSchema).max(520),
  })
  .superRefine((value, ctx) => {
    value.launch_weeks.forEach((week, index) => {
      if (week.week !== index + 1) {
        ctx.addIssue({
          code: 'custom',
          path: ['launch_weeks', index, 'week'],
          message: `launch weeks must run 1..n in order (expected ${index + 1})`,
        });
      }
    });

    const launchEnd = value.launch_start
      ? new Date(
          new Date(`${value.launch_start}T00:00:00Z`).getTime() +
            value.launch_weeks.length * 7 * DAY_MS,
        )
          .toISOString()
          .slice(0, 10)
      : null;
    const seen = new Set<string>();
    value.weeks.forEach((week, index) => {
      if (seen.has(week.iso_week)) {
        ctx.addIssue({
          code: 'custom',
          path: ['weeks', index, 'iso_week'],
          message: `${week.iso_week} is listed twice`,
        });
      }
      seen.add(week.iso_week);
      const monday = mondayOfIsoWeek(week.iso_week);
      if (
        monday &&
        value.launch_start &&
        launchEnd &&
        monday >= value.launch_start &&
        monday < launchEnd
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['weeks', index, 'iso_week'],
          message: `${week.iso_week} is a Launch week`,
        });
      }
    });

    // A Day 7 exclusive is never given again (DR R5, R12).
    const slots = [
      ...value.launch_weeks.map((w, i) => ({ path: ['launch_weeks', i], w })),
      ...value.weeks.map((w, i) => ({ path: ['weeks', i], w })),
    ];
    const uses = new Map<string, number>();
    for (const { w } of slots) {
      for (const day of ITEM_DAYS) {
        uses.set(w[day].item_id, (uses.get(w[day].item_id) ?? 0) + 1);
      }
    }
    for (const { path, w } of slots) {
      if ((uses.get(w.day7.item_id) ?? 0) > 1) {
        ctx.addIssue({
          code: 'custom',
          path: [...path, 'day7', 'item_id'],
          message: `Day 7 exclusive ${w.day7.item_id} is used more than once`,
        });
      }
    }
  });

export type DailyRewardWeeksConfig = z.infer<typeof dailyRewardWeeksSchema>;
export type DailyWeekItems = Pick<
  z.infer<typeof launchWeekSchema>,
  'day3' | 'day5' | 'day7'
>;
export type DailyRental = z.infer<typeof rentalSchema>;

function item(item_id: string, en: string): DailyRotationItem {
  return { item_id, name: { en, ar: null }, asset_ref: null };
}

/** Day 5 until live-ops sets the week's drop car. */
const rental = (): DailyRental => ({
  car_id: null,
  minutes: DAY5_RENTAL_DEFAULT_MIN,
});

/**
 * Daily_Reward GDD sheet "Weekly Items" (Launch weeks 1–8, GDD sync
 * 2026-10-24): Day 3 and Day 7 items. Day 5 is the drop-car rental every
 * week (car set by live-ops; drop cars are not in the GDD yet). The sheet's
 * "Reserve ID (later Day 3)" items are not scheduled here; live-ops uses them
 * as later Day 3s.
 */
export const DAILY_REWARD_LAUNCH_WEEKS: DailyRewardWeeksConfig['launch_weeks'] =
  [
    {
      week: 1,
      day3: item('TRL-020', 'Amber Haze Drift Trail'),
      day5: rental(),
      day7: item('TRL-021', 'Royal Serpent Gold Drift Trail'),
    },
    {
      week: 2,
      day3: item('UGL-013', 'Electric Gold Neon Underglow'),
      day5: rental(),
      day7: item('DEC-021', 'Al Buraq Decal (Animated, Epic)'),
    },
    {
      week: 3,
      day3: item('TRL-022', 'Royal Blue Drift Trail (tire smoke)'),
      day5: rental(),
      day7: item('UGL-014', 'Gold Dust Neon Underglow'),
    },
    {
      week: 4,
      day3: item('DEC-022', 'Sand Dune Decal (Rare)'),
      day5: rental(),
      day7: item('PDC-012', 'Sultan Seal Engraved Plate Deco'),
    },
    {
      week: 5,
      day3: item('TRL-036', 'Night Haze Drift Trail'),
      day5: rental(),
      day7: item('TRL-037', 'Midnight Gold Drift Trail'),
    },
    {
      week: 6,
      day3: item('UGL-021', 'Electric Violet Neon Underglow'),
      day5: rental(),
      day7: item('DEC-033', 'Falcon of the Night Decal (Animated, Epic)'),
    },
    {
      week: 7,
      day3: item('TRL-038', 'Silver Smoke Drift Trail (tire smoke)'),
      day5: rental(),
      day7: item('UGL-022', 'Moon Dust Neon Underglow'),
    },
    {
      week: 8,
      day3: item('DEC-034', 'City Lights Decal (Rare)'),
      day5: rental(),
      day7: item('PDC-019', 'Falcon Seal Engraved Plate Deco'),
    },
  ];

export const DAILY_REWARD_WEEKS_DEFAULTS: DailyRewardWeeksConfig = {
  launch_start: null,
  launch_weeks: DAILY_REWARD_LAUNCH_WEEKS,
  weeks: [],
};
