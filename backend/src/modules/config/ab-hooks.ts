import type { DailyRewardConfig } from './keys/daily-reward.schema';
import type { MissionRcTable } from './keys/economy.schema';
import type { SubscriptionsConfig } from './keys/subscriptions.schema';

/**
 * BF16 (Maulik §70 item 4): pure parts of the server-side A/B arms of
 * EX-006 (Daily Reward RC split), EX-007 (daily mission RC) and EX-013 (Falcon
 * Vault price). The service side is `AbHooksService` (`modules/ab-hooks`).
 *
 * A variant value that does not fit the live config is ignored: the Captain
 * gets control and no exposure (A/B Architecture fail-safe = control).
 */

/** A/B Specs › Target Audience / Exclusions. */
export const EX006_MIN_INSTALL_DAY = 3; // "New installs <D3" excluded (D0 = install day)
export const EX007_MIN_MATCHES = 10; // "Match-10+ actives"
export const EX013_MIN_MATCHES = 15; // "Match-15+ MAU seeing sub page"

/** Day 1 / Day 4 RC of the weekly calendar (Daily Reward Weekly Calendar). */
export interface DailyRcShape {
  day1: number;
  day4: number;
}

/** The live shape (the control arm), or null when Day 1 or Day 4 is not an RC day. */
export function liveRcShape(cfg: DailyRewardConfig): DailyRcShape | null {
  const day1 = cfg.days.day1.rc;
  const day4 = cfg.days.day4.rc;
  return day1 > 0 && day4 > 0 ? { day1, day4 } : null;
}

/**
 * A variant's `daily_calendar.daily_rc`, or null when it is not two
 * whole positive RC amounts with the live weekly total (Backlog EX-006
 * guardrail "faucet total (fixed 350)": the test moves RC between the two
 * days, never adds or removes any).
 */
export function variantRcShape(
  value: unknown,
  live: DailyRcShape | null,
): DailyRcShape | null {
  if (!live || !value || typeof value !== 'object') return null;
  const { day1, day4 } = value as Record<string, unknown>;
  if (
    !Number.isInteger(day1) ||
    !Number.isInteger(day4) ||
    (day1 as number) < 1 ||
    (day4 as number) < 1
  ) {
    return null;
  }
  const shape = { day1: day1 as number, day4: day4 as number };
  return shape.day1 + shape.day4 === live.day1 + live.day4 ? shape : null;
}

/** The fixed days with Day 1 / Day 4 RC set to `shape` (a copy). */
export function applyRcShape(
  cfg: DailyRewardConfig,
  shape: DailyRcShape,
): DailyRewardConfig {
  return {
    ...cfg,
    days: {
      ...cfg.days,
      day1: { ...cfg.days.day1, rc: shape.day1 },
      day4: { ...cfg.days.day4, rc: shape.day4 },
    },
  };
}

export type DailyMissionRc = MissionRcTable['daily'];

/** A variant's `economy.mission_rc_table.daily`, or null when it is not three whole RC amounts. */
export function variantMissionDaily(value: unknown): DailyMissionRc | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const ok = (['easy', 'medium', 'hard'] as const).every(
    (k) => Number.isInteger(row[k]) && (row[k] as number) >= 0,
  );
  return ok
    ? {
        easy: row.easy as number,
        medium: row.medium as number,
        hard: row.hard as number,
      }
    : null;
}

/** The RC table with its daily row replaced (weekly unchanged). */
export function withMissionDaily(
  table: MissionRcTable,
  daily: DailyMissionRc,
): MissionRcTable {
  return { ...table, daily: { ...daily } };
}

/**
 * Play product ids the Falcon Vault can be sold as right now: the Falcon
 * product and its enabled `alt_products` (EX-013 B). Empty when Falcon is
 * not on sale.
 */
export function falconProductIds(cfg: SubscriptionsConfig): string[] {
  const main = cfg.products.find((p) => p.kind === 'falcon' && p.enabled);
  if (!main) return [];
  return [
    main.product_id,
    ...(cfg.alt_products ?? [])
      .filter((a) => a.kind === 'falcon' && a.enabled)
      .map((a) => a.product_id),
  ];
}

/** A variant's `subscriptions.falcon_product`, or null when it is not a Falcon product on sale. */
export function variantFalconProduct(
  value: unknown,
  cfg: SubscriptionsConfig,
): string | null {
  return typeof value === 'string' && falconProductIds(cfg).includes(value)
    ? value
    : null;
}

/** Server-day index of `at` from the install day (D0 = the install day). */
export function installDayAt(
  createdAt: Date,
  at: Date,
  dayKey: (d: Date) => string,
): number {
  const day = (d: Date) => Date.parse(`${dayKey(d)}T00:00:00Z`) / 86_400_000;
  return Math.round(day(at) - day(createdAt));
}

/** ISO 3166-1 alpha-2 as sent by the client (Play Billing country), or null. */
export function countryCodeOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(v) ? v : null;
}

const RIYADH_OFFSET_MS = 3 * 3_600_000;
const DAY_MS = 86_400_000;

/**
 * BF16 (Maulik §83 #3): term length of the term-based tests: EX-006 the
 * Mon–Sun Daily Reward week, EX-007 the mission day (both Riyadh). Other
 * tests have no term.
 */
const AB_TERM_DAYS: Readonly<Record<string, number>> = {
  'EX-006': 7,
  'EX-007': 1,
};

/** The start of the term that holds `at` (Riyadh), or null when the test has no term. */
export function abTermStart(expId: string, at: Date): Date | null {
  const days = AB_TERM_DAYS[expId];
  if (!days) return null;
  const local = new Date(at.getTime() + RIYADH_OFFSET_MS);
  const midnight = Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate(),
  );
  const back = days === 7 ? (local.getUTCDay() + 6) % 7 : 0; // Monday start
  return new Date(midnight - back * DAY_MS - RIYADH_OFFSET_MS);
}

/** The start of the next term after `at`, or null when the test has no term. */
export function abNextTermStart(expId: string, at: Date): Date | null {
  const start = abTermStart(expId, at);
  return start && new Date(start.getTime() + AB_TERM_DAYS[expId] * DAY_MS);
}
