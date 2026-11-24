import {
  OrderPrice,
  ReceiptValidator,
  ReceiptValidatorError,
  ValidatedPurchase,
  VoidedPurchase,
} from './receipt-validator';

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
 */
export class FakeReceiptValidator implements ReceiptValidator {
  readonly name = 'fake' as const;
  private readonly voided = new Map<string, Date>();
  /** orderId → productId of the fake orders validated here (`orderPrice`). */
  private readonly orders = new Map<string, string>();
  readonly acknowledged = new Set<string>();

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
    return this.run(() =>
      [...this.voided]
        .filter(([, at]) => at >= since)
        .map(([purchaseToken, voidedAt]) => ({
          purchaseToken,
          orderId: null,
          voidedAt,
          kind: 'product' as const,
        })),
    );
  }

  /** USD from the product id (`rg_999` → $9.99), like the store would show it. */
  orderPrice(orderId: string): Promise<OrderPrice | null> {
    return this.run(() => {
      const cents = /^rg_(\d+)$/.exec(this.orders.get(orderId) ?? '');
      return cents
        ? { currencyCode: 'USD', amount: Number(cents[1]) / 100 }
        : null;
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
