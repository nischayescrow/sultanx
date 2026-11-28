import { readFileSync } from 'node:fs';
import { GoogleAuth } from 'google-auth-library';
import {
  OrderPrice,
  ReceiptValidator,
  ReceiptValidatorError,
  SubscriptionStoreState,
  ValidatedPurchase,
  ValidatedSubscription,
  VoidedPurchase,
} from './receipt-validator';

const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3';

/** purchases.products resource (Play Developer API v3). */
interface ProductPurchase {
  orderId?: string;
  /** 0 purchased · 1 cancelled · 2 pending. */
  purchaseState?: number;
  /** 0 yet to be acknowledged · 1 acknowledged. */
  acknowledgementState?: number;
  purchaseTimeMillis?: string;
  obfuscatedExternalAccountId?: string;
  /** 0 = licence tester; absent for real purchases. */
  purchaseType?: number;
}

interface VoidedPurchaseList {
  voidedPurchases?: {
    purchaseToken: string;
    orderId?: string;
    voidedTimeMillis?: string;
    /** 0 = one-time product, 1 = subscription. */
    kind?: number;
  }[];
}

/** purchases.subscriptionsv2 resource (Play Developer API v3; M19). */
interface SubscriptionPurchaseV2 {
  subscriptionState?: string;
  latestOrderId?: string;
  linkedPurchaseToken?: string;
  /** ISO 3166-1 alpha-2 country of the buyer's Play store at purchase. */
  regionCode?: string;
  startTime?: string;
  acknowledgementState?: string;
  testPurchase?: Record<string, unknown>;
  externalAccountIdentifiers?: { obfuscatedExternalAccountId?: string };
  lineItems?: {
    productId?: string;
    expiryTime?: string;
    latestSuccessfulOrderId?: string;
    autoRenewingPlan?: { autoRenewEnabled?: boolean };
  }[];
}

const SUBSCRIPTION_STATES: Record<string, SubscriptionStoreState> = {
  SUBSCRIPTION_STATE_ACTIVE: 'active',
  SUBSCRIPTION_STATE_CANCELED: 'canceled',
  SUBSCRIPTION_STATE_IN_GRACE_PERIOD: 'grace',
  SUBSCRIPTION_STATE_ON_HOLD: 'on_hold',
  SUBSCRIPTION_STATE_PAUSED: 'paused',
  SUBSCRIPTION_STATE_EXPIRED: 'expired',
  SUBSCRIPTION_STATE_PENDING: 'pending',
  SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED: 'expired',
};

/** orders resource (Play Developer API v3 Orders API): what the buyer paid. */
interface PlayOrder {
  total?: { currencyCode?: string; units?: string; nanos?: number };
}

/**
 * Google Play Developer API over REST with a service account (ported from
 * the old `feature/newStore` iap module). Needs GOOGLE_PLAY_PACKAGE_NAME and
 * GOOGLE_PLAY_SERVICE_ACCOUNT (a key file path or the key JSON); until both
 * are set every call fails with `not_configured` (purchases answer 503).
 * The credentials are never logged.
 */
export class GooglePlayValidator implements ReceiptValidator {
  readonly name = 'google' as const;
  private auth: GoogleAuth | null = null;

  constructor(
    private readonly packageName: string,
    private readonly serviceAccount: string,
  ) {}

  async validateProduct(
    productId: string,
    purchaseToken: string,
  ): Promise<ValidatedPurchase> {
    const p = await this.request<ProductPurchase>(
      `/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}`,
    );
    return {
      productId,
      orderId: p.orderId ?? null,
      state:
        p.purchaseState === 0
          ? 'purchased'
          : p.purchaseState === 2
            ? 'pending'
            : 'cancelled',
      obfuscatedAccountId: p.obfuscatedExternalAccountId ?? null,
      isTest: p.purchaseType === 0,
      acknowledged: p.acknowledgementState === 1,
      purchaseTime: p.purchaseTimeMillis
        ? new Date(Number(p.purchaseTimeMillis))
        : null,
    };
  }

  async acknowledgeProduct(
    productId: string,
    purchaseToken: string,
  ): Promise<void> {
    await this.request(
      `/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`,
      'POST',
    );
  }

  async validateSubscription(
    purchaseToken: string,
  ): Promise<ValidatedSubscription> {
    const sub = await this.request<SubscriptionPurchaseV2>(
      `/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`,
    );
    const line = sub.lineItems?.[0];
    return {
      productId: line?.productId ?? null,
      state: SUBSCRIPTION_STATES[sub.subscriptionState ?? ''] ?? 'expired',
      latestOrderId: line?.latestSuccessfulOrderId ?? sub.latestOrderId ?? null,
      linkedPurchaseToken: sub.linkedPurchaseToken ?? null,
      startTime: sub.startTime ? new Date(sub.startTime) : null,
      expiresAt: line?.expiryTime ? new Date(line.expiryTime) : null,
      autoRenewing: line?.autoRenewingPlan?.autoRenewEnabled ?? false,
      acknowledged:
        sub.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
      obfuscatedAccountId:
        sub.externalAccountIdentifiers?.obfuscatedExternalAccountId ?? null,
      isTest: !!sub.testPurchase,
      regionCode: sub.regionCode ? sub.regionCode.toUpperCase() : null,
    };
  }

  async acknowledgeSubscription(
    productId: string,
    purchaseToken: string,
  ): Promise<void> {
    await this.request(
      `/purchases/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`,
      'POST',
    );
  }

  async listVoided(since: Date): Promise<VoidedPurchase[]> {
    // type=1: subscription orders as well as one-time products (M19).
    const list = await this.request<VoidedPurchaseList>(
      `/purchases/voidedpurchases?startTime=${since.getTime()}&type=1`,
    );
    return (list.voidedPurchases ?? []).map((v) => ({
      purchaseToken: v.purchaseToken,
      orderId: v.orderId ?? null,
      voidedAt: new Date(Number(v.voidedTimeMillis ?? Date.now())),
      kind: v.kind === 1 ? 'subscription' : 'product',
    }));
  }

  async orderPrice(orderId: string): Promise<OrderPrice | null> {
    const o = await this.request<PlayOrder>(
      `/orders/${encodeURIComponent(orderId)}`,
    );
    const t = o.total;
    if (!t?.currencyCode) return null;
    return {
      currencyCode: t.currencyCode,
      amount: Number(t.units ?? 0) + (t.nanos ?? 0) / 1e9,
    };
  }

  private async request<T>(path: string, method = 'GET'): Promise<T> {
    const client = await this.client().getClient();
    try {
      const res = await client.request<T>({
        url: `${API}/applications/${encodeURIComponent(this.packageName)}${path}`,
        method,
      });
      return res.data;
    } catch (error) {
      const status = (error as { response?: { status?: number } }).response
        ?.status;
      if (status === 400 || status === 404 || status === 410) {
        throw new ReceiptValidatorError(
          'invalid_token',
          `Google Play rejected the request (${status})`,
        );
      }
      throw new ReceiptValidatorError(
        'unavailable',
        `Google Play request failed (${status ?? 'network'})`,
      );
    }
  }

  private client(): GoogleAuth {
    if (this.auth) return this.auth;
    if (!this.packageName || !this.serviceAccount) {
      throw new ReceiptValidatorError(
        'not_configured',
        'GOOGLE_PLAY_PACKAGE_NAME / GOOGLE_PLAY_SERVICE_ACCOUNT are not set',
      );
    }
    let credentials: Record<string, string>;
    try {
      const json = this.serviceAccount.trim().startsWith('{')
        ? this.serviceAccount
        : readFileSync(this.serviceAccount, 'utf8');
      credentials = JSON.parse(json) as Record<string, string>;
    } catch {
      throw new ReceiptValidatorError(
        'not_configured',
        'GOOGLE_PLAY_SERVICE_ACCOUNT could not be read',
      );
    }
    this.auth = new GoogleAuth({ credentials, scopes: [SCOPE] });
    return this.auth;
  }
}
