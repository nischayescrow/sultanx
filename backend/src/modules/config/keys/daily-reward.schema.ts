import * as z from 'zod';
import { AssetType } from '@/modules/assetData/schemas/assetData.schema';

/** Permanent catalog item id (Categories: PREFIX-###, kit items CAR-###-K#). */
export const CATALOG_ITEM_ID = /^[A-Z]{3}-\d{3}(-K\d)?$/;

/** True when a `YYYY-MM-DD` calendar date is a Monday. */
export function isMondayKey(dayKey: string): boolean {
  const at = new Date(`${dayKey}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.getUTCDay() === 1;
}

/** Inventory types a rotating cosmetic can be granted as (legacy numeric catalog). */
const GRANTABLE_TYPES = Object.values(AssetType).filter(
  (t) =>
    t !== AssetType.CURRENCY && t !== AssetType.XP && t !== AssetType.COMBO,
) as [AssetType, ...AssetType[]];

const lxpBoostSchema = z.strictObject({
  /** Multiplies LXP only (DR R6); never RC or RankXP. */
  multiplier: z.number().gt(1).max(10),
  /** Timer starts on claim (DR R6). */
  duration_s: z
    .number()
    .int()
    .min(60)
    .max(7 * 86_400),
});

/**
 * Days 1, 2, 4, 6 are identical every week (DR R3). One reward per day (DR
 * R13): either RC or an LXP boost, never both.
 */
const fixedDaySchema = z
  .strictObject({
    /** Base RC before the Prosperity Index (ledger source DAILY_BONUS). */
    rc: z.number().int().min(0).max(100_000),
    lxp_boost: lxpBoostSchema.nullable(),
  })
  .refine(
    (day) => day.rc > 0 !== (day.lxp_boost !== null),
    'one reward per day: RC or an LXP boost, not both or neither (DR R13)',
  );

/** One Day 3 / Day 7 cosmetic (Daily_Reward Weekly Items; `daily_reward_weeks` key). */
export const rotationItemSchema = z.strictObject({
  item_id: z.string().regex(CATALOG_ITEM_ID, 'expected PREFIX-###'),
  name: z.strictObject({
    en: z.string().min(1).max(120),
    /** The GDD has English names only; null until localized. */
    ar: z.string().min(1).max(120).nullable(),
  }),
  /**
   * Legacy numeric catalog row that inventory can grant today. Null until an
   * admin maps it; the claim then records the item id only and the grant
   * waits for the PREFIX-### catalog (P6.1) backfill.
   */
  asset_ref: z
    .strictObject({
      asset_type: z.enum(GRANTABLE_TYPES),
      asset_id: z.number().int().min(0),
    })
    .nullable(),
});

/**
 * `daily_reward` key: the fixed days of the weekly login calendar
 * (Daily_Reward GDD). The Day 3 / Day 7 items and the Day 5 rental of each
 * week are in the `daily_reward_weeks` key (MF4: every week is independent,
 * no loop).
 *
 * - `days`: the fixed days (RC × Prosperity, LXP boosts), same every week.
 * - `legacy_bumper`: keeps the shipped client's bumper claim working
 *   (`isBumper=true`). Turn off at the client cutover (P5.7.5).
 */
export const dailyRewardSchema = z.strictObject({
  days: z.strictObject({
    day1: fixedDaySchema,
    day2: fixedDaySchema,
    day4: fixedDaySchema,
    day6: fixedDaySchema,
  }),
  legacy_bumper: z.boolean(),
});

/**
 * Reads a payload stored before MF4 (with the 8-week loop): the loop fields
 * moved to `daily_reward_weeks` (migration `mf4DailyRewardWeeks`).
 */
export function upgradeStoredDailyReward(stored: unknown): unknown {
  if (!stored || typeof stored !== 'object') return stored;
  const rest = { ...(stored as Record<string, unknown>) };
  delete rest.rotation;
  delete rest.rotation_anchor;
  return rest;
}

export type DailyRewardConfig = z.infer<typeof dailyRewardSchema>;
export type DailyRotationItem = z.infer<typeof rotationItemSchema>;
export type DailyLxpBoost = z.infer<typeof lxpBoostSchema>;

/** Daily_Reward GDD: Weekly Calendar (fixed days, GDD sync 2026-10-24). */
export const DAILY_REWARD_DEFAULTS: DailyRewardConfig = {
  days: {
    day1: { rc: 150, lxp_boost: null },
    day2: { rc: 0, lxp_boost: { multiplier: 2, duration_s: 2 * 3600 } },
    day4: { rc: 200, lxp_boost: null },
    day6: { rc: 0, lxp_boost: { multiplier: 2, duration_s: 4 * 3600 } },
  },
  legacy_bumper: true,
};
