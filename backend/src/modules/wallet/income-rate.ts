/**
 * M22 ECO-04 "days away" rate (Tycoon Economy #9, GDD 2026-11-24; Maulik §54,
 * replaces §47's fixed rate). days = ceil(RC to go ÷ per_day).
 * - own     : the Captain's own income, the average RC a day over the last
 *             7 full Riyadh days (ECO-04a "Your income"), once the account has
 *             7 days of history;
 * - regular : under 7 days of history, the live-ops Regular Captain rate
 *             `economy.regular_rc_per_day` (default 320, ADM-42; ECO-04c
 *             "Typical income").
 * An own average under 1 RC a day (no income for a whole week) also uses the
 * regular rate (Ashish BF13 Q2, Tycoon #9). The client words the line by
 * `basis`: own "at your income", regular "at a typical income".
 */
export interface IncomeRate {
  per_day: number;
  basis: 'own' | 'regular';
}

/** Days of income history before the own average takes over (Tycoon #9). */
export const OWN_RATE_HISTORY_DAYS = 7;

/** ADM-42 default when live-ops stores no value. */
export const DEFAULT_REGULAR_RC_PER_DAY = 320;

export function regularRate(perDay: number | undefined): IncomeRate {
  const n = Math.floor(perDay ?? 0);
  return {
    per_day: n >= 1 ? n : DEFAULT_REGULAR_RC_PER_DAY,
    basis: 'regular',
  };
}

/**
 * The rate one Captain's days use.
 * @param historyDays full Riyadh days since the account's first day (today = 0)
 * @param lastWeekRc  income RC credited over the 7 full days before today
 */
export function captainRate(
  regularPerDay: number | undefined,
  historyDays: number,
  lastWeekRc: number,
): IncomeRate {
  if (historyDays >= OWN_RATE_HISTORY_DAYS) {
    const avg = Math.floor(Math.max(0, lastWeekRc) / OWN_RATE_HISTORY_DAYS);
    if (avg >= 1) return { per_day: avg, basis: 'own' };
  }
  return regularRate(regularPerDay);
}
