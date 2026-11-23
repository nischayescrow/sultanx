/** A one-time product purchase as the platform store reports it. */
export interface ValidatedPurchase {
  productId: string;
  orderId: string | null;
  /** `pending` = the payment is not done yet (e.g. cash at a shop): grant nothing. */
  state: 'purchased' | 'pending' | 'cancelled';
  /** The account hash the client passed to the billing flow, if any. */
  obfuscatedAccountId: string | null;
  /** Licence-tester purchase: no money changed hands. */
  isTest: boolean;
  acknowledged: boolean;
  purchaseTime: Date | null;
}

/** A refunded, charged-back or revoked purchase (Play voided purchases). */
export interface VoidedPurchase {
  purchaseToken: string;
  orderId: string | null;
  voidedAt: Date;
  /** One-time product or a subscription order (subscriptions: M19). */
  kind: 'product' | 'subscription';
}

/** Why validation could not finish (not a verdict on the purchase). */
export class ReceiptValidatorError extends Error {
  constructor(
    readonly reason: 'not_configured' | 'invalid_token' | 'unavailable',
    message: string,
  ) {
    super(message);
  }
}

/** Nest token for the validator `IapModule` picks from the environment. */
export const RECEIPT_VALIDATOR = Symbol('RECEIPT_VALIDATOR');

/**
 * M18 · Server-side receipt validation (Google Play). The real validator
 * talks to the Google Play Developer API; the fake one (local / tests only)
 * accepts made-up tokens and can never run in production
 * (`validator.factory.ts`).
 */
export interface ReceiptValidator {
  readonly name: 'google' | 'fake';

  /** Looks the token up with the store. */
  validateProduct(
    productId: string,
    purchaseToken: string,
  ): Promise<ValidatedPurchase>;

  /**
   * Acknowledges a granted purchase, so Play does not refund it after 3
   * days. The client then finishes (consumes) it so it can be bought again.
   */
  acknowledgeProduct(productId: string, purchaseToken: string): Promise<void>;

  /** Refunded / charged-back / revoked purchases since `since` (Play keeps 30 days). */
  listVoided(since: Date): Promise<VoidedPurchase[]>;
}
