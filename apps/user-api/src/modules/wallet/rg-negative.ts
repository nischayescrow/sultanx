import { BadRequestException } from '@nestjs/common';

/**
 * M18b (Ashish 2026-11-23, RG refunds): a refunded pack takes its full RG
 * back even when it was spent, so the RG balance can go negative. While it
 * is, every RG spend is refused with this code (RC is not affected); the
 * next RG pack fills the gap first.
 */
export const RG_NEGATIVE = 'RG_NEGATIVE';

export function rgNegativeError(balance: number): BadRequestException {
  return new BadRequestException({
    code: RG_NEGATIVE,
    message:
      'Your Royal Gold balance is below zero. Your next Royal Gold purchase covers this first.',
    balance,
  });
}

/**
 * The 400 a spend pre-check throws when the balance does not cover the
 * price: `insufficient_rc` / `insufficient_rg`, or `RG_NEGATIVE` when the RG
 * balance is below zero. `extra` keeps each caller's own fields (price,
 * short, …).
 */
export function insufficientBalanceError(
  currency: 'RC' | 'RG',
  balance: number,
  message: string,
  extra: Record<string, unknown> = {},
): BadRequestException {
  if (currency === 'RG' && balance < 0) return rgNegativeError(balance);
  return new BadRequestException({
    code: currency === 'RC' ? 'insufficient_rc' : 'insufficient_rg',
    message,
    ...extra,
  });
}

/** True for the `RG_NEGATIVE` 400 (callers that re-map balance errors keep it). */
export function isRgNegativeError(error: unknown): boolean {
  if (!(error instanceof BadRequestException)) return false;
  const body = error.getResponse();
  return (
    typeof body === 'object' &&
    body !== null &&
    (body as { code?: unknown }).code === RG_NEGATIVE
  );
}
