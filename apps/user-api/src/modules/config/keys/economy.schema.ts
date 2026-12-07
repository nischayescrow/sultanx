import * as z from 'zod';

const rc = z.number().int().min(0).max(100_000);

const difficultyRc = z.strictObject({
  easy: rc,
  medium: rc,
  hard: rc,
});

/**
 * `economy` key: RC amounts and economy alerts owned by config, not code.
 *
 * - `level_up_rc`: RC per Player Level up (G-01: +50 RC only; used by M08).
 * - `base_pay_rc`: Base pay per completed Drift Duel / Elimination match
 *   (GDD 2026-10-21: +10 RC; read by the match rewards in G01).
 * - `rc_daily_alert`: a player's RC earned in one Riyadh day above this
 *   raises the `rc_daily_alert` analytics event (Analytics › Alerts: model
 *   ~300 RC/day + 20 %).
 * - `ach_tier_rc`: RC with every achievement tier, next to its Player Title
 *   (Achievements R2: 100 RC; MF5).
 * - `rank_promotion_rc`: RC on every full-rank promotion, every season,
 *   re-climbs after the soft reset included (Rank Rewards R3: 200 RC; MF5).
 * - `mission_rc_table`: mission RC by cadence and difficulty (Mission Machine
 *   › RC Rewards: daily 15/20/35, weekly 35/55/80; MF5).
 * - `regular_rc_per_day`: what a Regular Captain earns a day. The Wishlist's
 *   "days away" = ceil(RC to go ÷ this) (UI Screen List ECO-04, Tycoon #9;
 *   M22 Maulik §47: a fixed rate, no personal average) and the Treasury
 *   Statement's Regular Captain example (week = 7 days). Default 320
 *   (ADM-42, Ashish; replaces Maulik §47's 300).
 *
 * All RC here is milestone/mission RC, so the Prosperity Index applies at
 * grant time (Tycoon #13; ADM-42 "How the values combine").
 */
export const economySchema = z.strictObject({
  level_up_rc: rc,
  base_pay_rc: rc,
  rc_daily_alert: z.number().int().min(1).max(1_000_000),
  /** Optional on write so an editor that predates it still saves (M22). */
  regular_rc_per_day: z.number().int().min(1).max(100_000).default(320),
  ach_tier_rc: rc,
  rank_promotion_rc: rc,
  mission_rc_table: z.strictObject({
    daily: difficultyRc,
    weekly: difficultyRc,
  }),
});

export type EconomyConfig = z.infer<typeof economySchema>;
export type MissionRcTable = EconomyConfig['mission_rc_table'];

export const ECONOMY_DEFAULTS: EconomyConfig = {
  level_up_rc: 50,
  base_pay_rc: 10,
  rc_daily_alert: 360,
  regular_rc_per_day: 320,
  ach_tier_rc: 100,
  rank_promotion_rc: 200,
  mission_rc_table: {
    daily: { easy: 15, medium: 20, hard: 35 },
    weekly: { easy: 35, medium: 55, hard: 80 },
  },
};

/**
 * Versions stored before MF5 have no achievement, promotion or mission RC;
 * reads fill the GDD defaults so the key keeps validating.
 */
export function upgradeStoredEconomy(stored: unknown): unknown {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
    return stored;
  }
  const row = stored as Record<string, unknown>;
  return {
    ...row,
    regular_rc_per_day:
      row.regular_rc_per_day ?? ECONOMY_DEFAULTS.regular_rc_per_day,
    ach_tier_rc: row.ach_tier_rc ?? ECONOMY_DEFAULTS.ach_tier_rc,
    rank_promotion_rc:
      row.rank_promotion_rc ?? ECONOMY_DEFAULTS.rank_promotion_rc,
    mission_rc_table:
      row.mission_rc_table ??
      structuredClone(ECONOMY_DEFAULTS.mission_rc_table),
  };
}
