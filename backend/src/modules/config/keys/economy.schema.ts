import * as z from 'zod';

const rc = z.number().int().min(0).max(100_000);

/**
 * `economy` key: RC amounts and economy alerts owned by config, not code.
 *
 * - `level_up_rc`: RC per Player Level up (G-01: +50 RC only; used by M08).
 * - `base_pay_rc`: Base pay per completed Drift Duel / Elimination match
 *   (GDD 2026-10-21: +10 RC; read by the match rewards in G01).
 * - `rc_daily_alert`: a player's RC earned in one Riyadh day above this
 *   raises the `rc_daily_alert` analytics event (Analytics › Alerts: model
 *   ~300 RC/day + 20 %).
 */
export const economySchema = z.strictObject({
  level_up_rc: rc,
  base_pay_rc: rc,
  rc_daily_alert: z.number().int().min(1).max(1_000_000),
});

export type EconomyConfig = z.infer<typeof economySchema>;

export const ECONOMY_DEFAULTS: EconomyConfig = {
  level_up_rc: 50,
  base_pay_rc: 10,
  rc_daily_alert: 360,
};
