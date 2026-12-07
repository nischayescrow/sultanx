/**
 * M22 ECO-06 Treasury Statement: "A Regular Captain earns about … a day and
 * about … a week" (Tycoon Economy, Personas: Regular ≈2,100 RC a week, ~300 a
 * day). The day rate is live-ops config (`economy.regular_rc_per_day`, the
 * same rate the Wishlist days use; default 320 per ADM-42); a week is 7 days.
 * Rounded to whole RC.
 * The canvas 5 board's sample week (2,075) is not used (GDD > UI 2).
 */
export const REGULAR_RC_PER_DAY = 320;

export function regularAt(
  index: number,
  perDay: number = REGULAR_RC_PER_DAY,
): { day: number; week: number } {
  return {
    day: Math.round(perDay * index),
    week: Math.round(perDay * 7 * index),
  };
}
