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

/** What the buyer paid for an order, in the buyer's currency (receipt `{price}`). */
export interface OrderPrice {
  /** ISO 4217, e.g. `SAR`. */
  currencyCode: string;
  amount: number;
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

  /**
   * M18b receipt `{price}`: the order's total as the buyer paid it (local
   * currency, taxes included); null when the store does not say.
   */
  orderPrice(orderId: string): Promise<OrderPrice | null>;
}

/** `{price}` as the store shows it: `$9.99`, `SAR 37.99` (Western digits, Phase 1). */
export function formatOrderPrice(p: OrderPrice): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: p.currencyCode,
    }).format(p.amount);
  } catch {
    return `${p.currencyCode} ${p.amount.toFixed(2)}`;
  }
}
