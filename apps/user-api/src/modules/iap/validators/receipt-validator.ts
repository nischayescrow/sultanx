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

/**
 * M19 · Store state of a subscription (Play `subscriptionsv2` states).
 * `canceled` = auto-renew turned off, still paid until `expiresAt`;
 * `grace` = the renewal payment failed, the store keeps access for the
 * grace period; `on_hold` / `paused` / `expired` = no access.
 */
export type SubscriptionStoreState =
  | 'active'
  | 'canceled'
  | 'grace'
  | 'on_hold'
  | 'paused'
  | 'expired'
  | 'pending';

/** A subscription purchase as the platform store reports it (M19). */
export interface ValidatedSubscription {
  productId: string | null;
  state: SubscriptionStoreState;
  /** The current paid order; a renewal changes it (GPA.x, GPA.x..0, GPA.x..1 …). */
  latestOrderId: string | null;
  /** The token this one replaced (resubscribe after a lapse, plan change). */
  linkedPurchaseToken: string | null;
  startTime: Date | null;
  /** End of the paid period (or of the grace period while in grace). */
  expiresAt: Date | null;
  autoRenewing: boolean;
  acknowledged: boolean;
  obfuscatedAccountId: string | null;
  /** Licence-tester purchase: no money changed hands. */
  isTest: boolean;
  /**
   * BF16 (Maulik §83 #1): the Play store country of the buyer at purchase
   * (ISO 3166-1 alpha-2, `subscriptionsv2.regionCode`); null when unknown.
   */
  regionCode?: string | null;
}

/** What the buyer paid for an order, in the buyer's currency (receipt `{price}`). */
export interface OrderPrice {
  /** ISO 4217, e.g. `SAR`. */
  currencyCode: string;
  amount: number;
}

/**
 * BF70 · TC-110: one subscription order as the store reports it. `paid` =
 * charged and kept; `pending` = not decided yet (payment or refund); `unpaid`
 * = cancelled before the charge; `refunded` = all or part went back.
 */
export interface StoreOrder {
  state: 'paid' | 'pending' | 'unpaid' | 'refunded';
  /** The service period the order paid for, when the store says it. */
  periodStart: Date | null;
  periodEnd: Date | null;
}

/** A refunded, charged-back or revoked purchase (Play voided purchases). */
export interface VoidedPurchase {
  purchaseToken: string;
  orderId: string | null;
  voidedAt: Date;
  /** One-time product or a subscription order (M19: the order of one term). */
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

  /** M19: looks a subscription token up with the store (Play `subscriptionsv2`). */
  validateSubscription(purchaseToken: string): Promise<ValidatedSubscription>;

  /** M19: acknowledges a subscription purchase (Play refunds it after 3 days without). */
  acknowledgeSubscription(
    productId: string,
    purchaseToken: string,
  ): Promise<void>;

  /**
   * Refunded / charged-back / revoked purchases since `since` (Play keeps
   * 30 days): one-time products and subscription orders (M19).
   */
  listVoided(since: Date): Promise<VoidedPurchase[]>;

  /**
   * M18b receipt `{price}`: the order's total as the buyer paid it (local
   * currency, taxes included); null when the store does not say.
   */
  orderPrice(orderId: string): Promise<OrderPrice | null>;

  /** BF70 · TC-110: was this subscription order paid? Null = the store does not know it. */
  subscriptionOrder(orderId: string): Promise<StoreOrder | null>;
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
