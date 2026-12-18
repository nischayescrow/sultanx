import {
  OrderPrice,
  ReceiptValidator,
  ReceiptValidatorError,
  StoreOrder,
  SubscriptionStoreState,
  ValidatedPurchase,
  ValidatedSubscription,
  VoidedPurchase,
} from './receipt-validator';

/** M19: a fake subscription token's store state. */
interface FakeSubscription {
  productId: string;
  id: string;
  state: SubscriptionStoreState;
  startTime: Date;
  expiresAt: Date;
  /** Renewed orders so far (0 = only the purchase). */
  renewals: number;
  autoRenewing: boolean;
  isTest: boolean;
  linkedPurchaseToken: string | null;
  /** BF16: Play store country at purchase (`subscriptionsv2.regionCode`). */
  regionCode: string | null;
}

/** Subscriptions › list prices (fake `{price}`). */
const FAKE_SUBSCRIPTION_USD: Record<string, number> = {
  falcon_vault: 4.99,
  royal_vault: 14.99,
  vip: 9.99,
};

/** Fake token states (local / tests only). */
const TOKEN =
  /^(fake|fake-pending|fake-cancelled|fake-test)\.([a-z0-9_]+)\.([A-Za-z0-9_-]{4,80})$/;

/**
 * Local / test stand-in for Google Play (`IAP_VALIDATOR=fake`). Anyone can
 * mint a fake token, so it runs only where `allowed()` says so (NODE_ENV
 * development or test, never production or soft launch): the factory refuses
 * to build it elsewhere and every call checks again (fail closed).
 *
 * Token formats (Unity's editor fake store sends `fake.<productId>.<transactionId>`):
 *   fake.<productId>.<id>            → purchased
 *   fake-pending.<productId>.<id>    → payment pending (nothing granted)
 *   fake-cancelled.<productId>.<id>  → cancelled / invalid
 *   fake-test.<productId>.<id>       → licence-tester purchase
 * `voidToken` marks a token refunded for `listVoided` (tests, local runs).
 *
 * M19 subscriptions use the same token formats. The first lookup starts a
 * paid term (now → now + one week / month; order `FAKE.<id>`); tests move it
 * with `renewSubscription` (next order `FAKE.<id>..N`, from `..0`), `setSubscription`
 * (state / expiry / auto-renew) and `voidSubscriptionOrder` (a refunded
 * term for `listVoided`).
 */
export class FakeReceiptValidator implements ReceiptValidator {
  readonly name = 'fake' as const;
  private readonly voided = new Map<string, Date>();
  /** orderId → productId of the fake orders validated here (`orderPrice`). */
  private readonly orders = new Map<string, string>();
  /** BF70: the store's subscription orders (`subscriptionOrder`). */
  private readonly book = new Map<string, StoreOrder>();
  readonly acknowledged = new Set<string>();
  /** M19: subscription tokens seen here (token → store state). */
  private readonly subs = new Map<string, FakeSubscription>();
  private readonly voidedOrders: VoidedPurchase[] = [];
  /** Test seam: the fake store's clock (subscription terms). */
  now: () => Date = () => new Date();
  /** Billing period of a subscription product (tests may override). */
  periodOf: (productId: string) => 'week' | 'month' = (productId) =>
    productId.includes('falcon') || productId.includes('week')
      ? 'week'
      : 'month';

  /** Test seam (BF16): store country given to new fake subscriptions. */
  regionCode: string | null = null;

  constructor(private readonly allowed: () => boolean) {}

  validateProduct(
    productId: string,
    purchaseToken: string,
  ): Promise<ValidatedPurchase> {
    return this.run(() => {
      const m = TOKEN.exec(purchaseToken);
      if (!m || m[2] !== productId) {
        throw new ReceiptValidatorError('invalid_token', 'Unknown fake token');
      }
      this.orders.set(`FAKE.${m[3]}`, productId);
      return {
        productId,
        orderId: `FAKE.${m[3]}`,
        state:
          m[1] === 'fake-pending'
            ? 'pending'
            : m[1] === 'fake-cancelled'
              ? 'cancelled'
              : 'purchased',
        obfuscatedAccountId: null,
        isTest: m[1] === 'fake-test',
        acknowledged: this.acknowledged.has(purchaseToken),
        purchaseTime: new Date(),
      };
    });
  }

  acknowledgeProduct(_productId: string, purchaseToken: string): Promise<void> {
    return this.run(() => {
      this.acknowledged.add(purchaseToken);
    });
  }

  listVoided(since: Date): Promise<VoidedPurchase[]> {
    return this.run(() => [
      ...[...this.voided]
        .filter(([, at]) => at >= since)
        .map(([purchaseToken, voidedAt]) => ({
          purchaseToken,
          orderId: null,
          voidedAt,
          kind: 'product' as const,
        })),
      ...this.voidedOrders.filter((v) => v.voidedAt >= since),
    ]);
  }

  validateSubscription(purchaseToken: string): Promise<ValidatedSubscription> {
    return this.run(() => {
      let sub = this.subs.get(purchaseToken);
      if (!sub) {
        const m = TOKEN.exec(purchaseToken);
        if (!m) {
          throw new ReceiptValidatorError(
            'invalid_token',
            'Unknown fake token',
          );
        }
        const start = this.now();
        sub = {
          productId: m[2],
          id: m[3],
          state:
            m[1] === 'fake-pending'
              ? 'pending'
              : m[1] === 'fake-cancelled'
                ? 'expired'
                : 'active',
          startTime: start,
          expiresAt: this.addPeriod(m[2], start),
          renewals: 0,
          autoRenewing: m[1] !== 'fake-cancelled',
          isTest: m[1] === 'fake-test',
          linkedPurchaseToken: null,
          regionCode: this.regionCode,
        };
        this.subs.set(purchaseToken, sub);
        this.note(sub, 'paid', start);
      }
      return this.subView(purchaseToken, sub);
    });
  }

  acknowledgeSubscription(
    _productId: string,
    purchaseToken: string,
  ): Promise<void> {
    return this.run(() => {
      this.acknowledged.add(purchaseToken);
    });
  }

  /**
   * The fake store order id of a subscription's term `n` (0 = the purchase;
   * the first renewal is `..0`, as on Play).
   */
  static orderId(id: string, n: number): string {
    return n === 0 ? `FAKE.${id}` : `FAKE.${id}..${n - 1}`;
  }

  /** Tests / local runs: the store renews (a new paid order and term). */
  renewSubscription(purchaseToken: string): ValidatedSubscription {
    this.guard();
    const sub = this.mustSub(purchaseToken);
    const from = sub.expiresAt > this.now() ? sub.expiresAt : this.now();
    sub.renewals += 1;
    sub.state = 'active';
    sub.autoRenewing = true;
    sub.expiresAt = this.addPeriod(sub.productId, from);
    this.note(sub, 'paid', from);
    return this.subView(purchaseToken, sub);
  }

  /**
   * BF15 tests / local runs: the renewal payment fails and the store enters
   * its grace period until `graceEnd`. Like Play's latest order (which also
   * lists declined orders), the renewal's order id shows at once; then
   * `setSubscription` moves it on: `active` (paid: grace recovered),
   * `on_hold` (payment failed), or `active` with a new expiry later (hold
   * recovered).
   */
  failRenewal(purchaseToken: string, graceEnd: Date): ValidatedSubscription {
    this.guard();
    const sub = this.mustSub(purchaseToken);
    const from = sub.expiresAt;
    sub.renewals += 1;
    sub.state = 'grace';
    sub.expiresAt = graceEnd;
    this.note(sub, 'pending', from);
    return this.subView(purchaseToken, sub);
  }

  /** Tests / local runs: grace, hold, cancel (auto-renew off), expiry … */
  setSubscription(
    purchaseToken: string,
    patch: Partial<
      Pick<
        FakeSubscription,
        | 'state'
        | 'expiresAt'
        | 'autoRenewing'
        | 'linkedPurchaseToken'
        | 'regionCode'
      >
    >,
  ): ValidatedSubscription {
    this.guard();
    const sub = this.mustSub(purchaseToken);
    Object.assign(sub, patch);
    const order = this.book.get(
      FakeReceiptValidator.orderId(sub.id, sub.renewals),
    );
    if (order?.state === 'pending' && patch.state && patch.state !== 'grace') {
      order.state = patch.state === 'active' ? 'paid' : 'unpaid';
      order.periodEnd = sub.expiresAt;
    }
    return this.subView(purchaseToken, sub);
  }

  /** Tests / local runs: one term's order refunded on the store. */
  voidSubscriptionOrder(
    purchaseToken: string,
    orderId: string,
    at = new Date(),
  ): void {
    this.guard();
    this.voidedOrders.push({
      purchaseToken,
      orderId,
      voidedAt: at,
      kind: 'subscription',
    });
    this.setOrder(orderId, { state: 'refunded' });
  }

  /** Tests / local runs: what the store says about one order (null = unknown to it). */
  setOrder(orderId: string, patch: Partial<StoreOrder> | null): void {
    this.guard();
    const order = this.book.get(orderId);
    if (!patch) this.book.delete(orderId);
    else if (order) Object.assign(order, patch);
  }

  subscriptionOrder(orderId: string): Promise<StoreOrder | null> {
    return this.run(() => {
      const order = this.book.get(orderId);
      return order ? { ...order } : null;
    });
  }

  private note(
    sub: FakeSubscription,
    state: StoreOrder['state'],
    periodStart: Date,
  ): void {
    this.book.set(FakeReceiptValidator.orderId(sub.id, sub.renewals), {
      state,
      periodStart,
      periodEnd: sub.expiresAt,
    });
  }

  private mustSub(purchaseToken: string): FakeSubscription {
    const sub = this.subs.get(purchaseToken);
    if (!sub) throw new Error(`fake subscription ${purchaseToken} not seen`);
    return sub;
  }

  private addPeriod(productId: string, from: Date): Date {
    const d = new Date(from);
    if (this.periodOf(productId) === 'week') d.setUTCDate(d.getUTCDate() + 7);
    else d.setUTCMonth(d.getUTCMonth() + 1);
    return d;
  }

  private subView(token: string, sub: FakeSubscription): ValidatedSubscription {
    const orderId = FakeReceiptValidator.orderId(sub.id, sub.renewals);
    this.orders.set(orderId, sub.productId);
    return {
      productId: sub.productId,
      state: sub.state,
      latestOrderId: sub.state === 'pending' ? null : orderId,
      linkedPurchaseToken: sub.linkedPurchaseToken,
      startTime: sub.startTime,
      expiresAt: sub.expiresAt,
      autoRenewing: sub.autoRenewing,
      acknowledged: this.acknowledged.has(token),
      obfuscatedAccountId: null,
      isTest: sub.isTest,
      regionCode: sub.regionCode,
    };
  }

  /** USD from the product id (`rg_999` → $9.99; M19 subscriptions: their list price), like the store would show it. */
  orderPrice(orderId: string): Promise<OrderPrice | null> {
    return this.run(() => {
      const product = this.orders.get(orderId) ?? '';
      const cents = /^rg_(\d+)$/.exec(product);
      if (cents) return { currencyCode: 'USD', amount: Number(cents[1]) / 100 };
      const usd = FAKE_SUBSCRIPTION_USD[product];
      return usd ? { currencyCode: 'USD', amount: usd } : null;
    });
  }

  /** Marks a token refunded on the "store" (tests, local Play Mode). */
  voidToken(purchaseToken: string, at = new Date()): void {
    this.guard();
    this.voided.set(purchaseToken, at);
  }

  /** Runs `fn` after the environment check; any throw becomes a rejection. */
  private run<T>(fn: () => T): Promise<T> {
    try {
      this.guard();
      return Promise.resolve(fn());
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }
  }

  private guard(): void {
    if (!this.allowed()) {
      throw new ReceiptValidatorError(
        'not_configured',
        'The fake receipt validator is refused outside development / test',
      );
    }
  }
}
