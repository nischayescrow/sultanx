import { InternalServerErrorException, Logger } from '@nestjs/common';
import {
  LedgerAsset,
  PURCHASE_SOURCES,
  RC_CREDIT_SOURCES,
  RG_CREDIT_SOURCES,
  WalletSource,
} from './types/wallet.type';

/** A credit that breaks the currency rules; nothing is written. */
export class LedgerPolicyException extends InternalServerErrorException {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super({ code, message });
  }
}

const logger = new Logger('LedgerPolicy');

/**
 * Currency rules every credit must pass before any write (CU-R1–R4, Handoff D4):
 * - RC is earned only. RC from a purchase (IAP, store, subscription, vault,
 *   bundle, promo) is a SEV-1: logged as `SEV1_RC_FROM_PURCHASE` and refused.
 * - RC can never be boosted by a multiplier (only the Prosperity Index moves it).
 * - RG is bought only: credits come from IAP, vaults, refunds or admin.
 */
export function assertCreditAllowed(input: {
  userId: string;
  asset: LedgerAsset;
  source: WalletSource;
  amount: number;
  idempotencyKey?: string;
  multiplier?: number;
}): void {
  const { userId, asset, source, amount, idempotencyKey } = input;
  const where = `user=${userId} source=${source} amount=${amount} key=${idempotencyKey ?? '-'}`;

  if (asset === LedgerAsset.RC) {
    if (PURCHASE_SOURCES.has(source)) {
      logger.error(`SEV1_RC_FROM_PURCHASE ${where}`);
      throw new LedgerPolicyException(
        'SEV1_RC_FROM_PURCHASE',
        'RC cannot come from a purchase',
      );
    }
    if (!RC_CREDIT_SOURCES.has(source)) {
      logger.error(`RC_SOURCE_NOT_ALLOWED ${where}`);
      throw new LedgerPolicyException(
        'RC_SOURCE_NOT_ALLOWED',
        `RC cannot be credited from ${source}`,
      );
    }
    if (input.multiplier !== undefined && input.multiplier !== 1) {
      logger.error(`SEV1_RC_BOOST ${where} multiplier=${input.multiplier}`);
      throw new LedgerPolicyException(
        'SEV1_RC_BOOST',
        'RC earn rate cannot be boosted',
      );
    }
  }

  if (asset === LedgerAsset.RG && !RG_CREDIT_SOURCES.has(source)) {
    logger.error(`RG_FROM_EARN_SOURCE ${where}`);
    throw new LedgerPolicyException(
      'RG_FROM_EARN_SOURCE',
      `RG cannot be credited from ${source}`,
    );
  }
}
