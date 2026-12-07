/**
 * Day 5 drop-car rental hook (Daily_Reward R15, Car Trial & Rental R12; MF4).
 *
 * The Daily Reward records the Day 5 claim on the server (one per player per
 * week, idempotent key below) but cannot grant the rental yet: the rental
 * system comes with M17. Until a module provides `DAILY_RENTAL_GRANTER`, the
 * claim is stored with status `pending_rental_system`; M17 then grants those
 * rows (query `rental.status`) and provides the granter for new claims.
 *
 * The granter must: start the timer on first drive (not on grant), let the
 * rental run out at `useBy` (the Monday reset) if never driven, never stack
 * with or extend a paid rental, and be idempotent on `idempotencyKey`.
 */
export const DAILY_RENTAL_GRANTER = Symbol('DAILY_RENTAL_GRANTER');

export interface DailyRentalGrant {
  userId: string;
  /** Catalog id of the week's Thursday drop car (CAR-###). */
  carId: string;
  /** Rental length once driven (admin config per week, default 30). */
  minutes: number;
  /** Use before the Monday 00:00 reset (Asia/Riyadh). */
  useBy: Date;
  /** `daily_rental:<userId>:<isoWeek>`: once per week. */
  idempotencyKey: string;
  /** The Daily Reward claim row id (audit reference). */
  claimId: string;
}

export interface DailyRentalGranter {
  grant(rental: DailyRentalGrant): Promise<{ rentalId: string }>;
}

/** Idempotency key of a week's Day 5 rental. */
export function dailyRentalKey(userId: string, isoWeek: string): string {
  return `daily_rental:${userId}:${isoWeek}`;
}
