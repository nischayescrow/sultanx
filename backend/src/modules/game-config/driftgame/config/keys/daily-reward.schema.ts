// Copied from DriftGame backend/src/modules/config/keys/daily-reward.schema.ts by `npm run config:sync`. Do not edit here.
/* eslint-disable */
import * as z from 'zod';
import { AssetType } from '@/modules/asset-data/schemas/assetData.schema';

/** Permanent catalog item id (Categories: PREFIX-###, kit items CAR-###-K#). */
export const CATALOG_ITEM_ID = /^[A-Z]{3}-\d{3}(-K\d)?$/;

/** Calendar date `YYYY-MM-DD` (Asia/Riyadh day key). */
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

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

/** Days 1, 2, 4, 6 are identical every week (DR R3). */
const fixedDaySchema = z.strictObject({
  /** Base RC before the Prosperity Index (ledger source DAILY_BONUS). */
  rc: z.number().int().min(0).max(100_000),
  lxp_boost: lxpBoostSchema.nullable(),
});

const rotationItemSchema = z.strictObject({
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

/** Days 3, 5, 7 of one rotation week (DR R4); Day 7 is the exclusive (DR R5). */
const rotationWeekSchema = z.strictObject({
  week: z.number().int().min(1),
  day3: rotationItemSchema,
  day5: rotationItemSchema,
  day7: rotationItemSchema,
});

/**
 * `daily_reward` key: the weekly login calendar (Daily_Reward GDD).
 *
 * - `days`: the fixed days (RC × Prosperity, LXP boosts).
 * - `rotation_anchor`: the Monday that starts rotation week 1. Rotation week =
 *   whole weeks since the anchor + 1. Null = no rotation yet (Days 3/5/7 locked).
 * - `rotation`: weeks 1..n in order. After the last week Days 3/5/7 stay
 *   locked until content adds weeks; nothing wraps, so a Day-7 exclusive is
 *   never issued twice (DR R5).
 * - `legacy_bumper`: keeps the shipped client's bumper claim working
 *   (`isBumper=true`). Turn off at the client cutover (P5.7.5).
 */
export const dailyRewardSchema = z
  .strictObject({
    days: z.strictObject({
      day1: fixedDaySchema,
      day2: fixedDaySchema,
      day4: fixedDaySchema,
      day6: fixedDaySchema,
    }),
    rotation_anchor: z
      .string()
      .regex(DAY_KEY, 'expected YYYY-MM-DD')
      .refine(isMondayKey, 'rotation_anchor must be a Monday')
      .nullable(),
    rotation: z.array(rotationWeekSchema).max(520),
    legacy_bumper: z.boolean(),
  })
  .superRefine((value, ctx) => {
    value.rotation.forEach((week, index) => {
      if (week.week !== index + 1) {
        ctx.addIssue({
          code: 'custom',
          path: ['rotation', index, 'week'],
          message: `weeks must run 1..n in order (expected ${index + 1})`,
        });
      }
    });
  });

export type DailyRewardConfig = z.infer<typeof dailyRewardSchema>;
export type DailyRotationItem = z.infer<typeof rotationItemSchema>;
export type DailyLxpBoost = z.infer<typeof lxpBoostSchema>;

function item(item_id: string, en: string): DailyRotationItem {
  return { item_id, name: { en, ar: null }, asset_ref: null };
}

/** Daily_Reward GDD: Weekly Calendar + Rotation sheet (weeks 1–8). */
export const DAILY_REWARD_DEFAULTS: DailyRewardConfig = {
  days: {
    day1: { rc: 50, lxp_boost: null },
    day2: { rc: 0, lxp_boost: { multiplier: 1.5, duration_s: 2 * 3600 } },
    day4: { rc: 100, lxp_boost: null },
    day6: { rc: 200, lxp_boost: { multiplier: 2, duration_s: 4 * 3600 } },
  },
  rotation_anchor: null,
  rotation: [
    {
      week: 1,
      day3: item('TRL-020', 'Amber Haze Drift Trail'),
      day5: item('STK-006', 'Desert Set Sticker Pack (×3 Rare)'),
      day7: item('TRL-021', 'Royal Serpent Gold Drift Trail'),
    },
    {
      week: 2,
      day3: item('UGL-013', 'Electric Gold Neon Underglow'),
      day5: item('HRN-006', 'Desert Wind Horn (Animated)'),
      day7: item('DEC-021', 'Al Buraq Decal (Animated, Legendary)'),
    },
    {
      week: 3,
      day3: item('TRL-022', 'Royal Blue Drift Trail (tire smoke)'),
      day5: item('PDC-011', 'Falcon Plate Frame (Animated)'),
      day7: item('UGL-014', 'Gold Dust Neon Underglow'),
    },
    {
      week: 4,
      day3: item('DEC-022', 'Sand Dune Decal Pack (×3 Rare)'),
      day5: item('TRL-023', 'Crimson Flash Drift Trail'),
      day7: item('PDC-012', 'Sultan Seal Engraved Plate Deco'),
    },
    {
      week: 5,
      day3: item('TRL-036', 'Night Haze Drift Trail'),
      day5: item('STK-012', 'Night Set Sticker Pack (×3 Rare)'),
      day7: item('TRL-037', 'Midnight Gold Drift Trail'),
    },
    {
      week: 6,
      day3: item('UGL-021', 'Electric Violet Neon Underglow'),
      day5: item('HRN-008', 'Night Call Horn (Animated)'),
      day7: item('DEC-033', 'Falcon of the Night Decal (Animated, Legendary)'),
    },
    {
      week: 7,
      day3: item('TRL-038', 'Silver Smoke Drift Trail (tire smoke)'),
      day5: item('PDC-018', 'Talon Plate Frame (Animated)'),
      day7: item('UGL-022', 'Moon Dust Neon Underglow'),
    },
    {
      week: 8,
      day3: item('DEC-034', 'City Lights Decal Pack (×3 Rare)'),
      day5: item('TRL-039', 'Indigo Flash Drift Trail'),
      day7: item('PDC-019', 'Falcon Seal Engraved Plate Deco'),
    },
  ],
  legacy_bumper: true,
};
