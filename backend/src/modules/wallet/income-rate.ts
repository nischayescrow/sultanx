/**
 * M22 ECO-04 "days away" rate (UI Screen List ECO-04, Tycoon Economy #9;
 * Maulik §47): a fixed Regular Captain rate from live-ops config
 * (`economy.regular_rc_per_day`, default 320 per ADM-42), not a personal average.
 * days = ceil(RC to go ÷ per_day).
 */
export interface IncomeRate {
  per_day: number;
  /** Always the Regular Captain rate ("About what a Regular Captain earns"). */
  basis: 'regular';
}

export function regularRate(perDay: number | undefined): IncomeRate {
  const n = Math.floor(perDay ?? 0);
  return { per_day: n >= 1 ? n : 320, basis: 'regular' };
}
