import { readFileSync } from 'node:fs';
import { GoogleAuth } from 'google-auth-library';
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

const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3';

/**
 * Google's own reason for a failed call, for the server log (no secrets: no
 * token, no key). Tells the two 401s apart:
 * - `oauth2…` (token endpoint): the service-account key is wrong, disabled or
 *   deleted (`invalid_grant` / `unauthorized_client`).
 * - `androidpublisher…`: the token is fine but Play refuses it, usually
 *   "The current user has insufficient permissions…" = the service account
 *   lacks this app's permissions in Play Console (new grants can take up to
 *   24 h; editing and saving an in-app product applies them sooner).
 */
type GoogleHttpError = {
  message?: string;
  config?: { url?: string | URL };
  response?: {
    status?: number;
    config?: { url?: string | URL };
    data?: unknown;
  };
};

/** The host Google answered from (token endpoint vs Play Developer API). */
export function googleErrorHost(error: unknown): string {
  const e = error as GoogleHttpError;
  const url = e.response?.config?.url ?? e.config?.url ?? '';
  try {
    return url ? new URL(String(url)).hostname : '';
  } catch {
    return '';
  }
}

/** True when the OAuth token request failed (credentials), not the Play call. */
export function isTokenEndpointError(error: unknown): boolean {
  const host = googleErrorHost(error);
  return host === 'oauth2.googleapis.com' || host === 'accounts.google.com';
}

export function describeGoogleError(error: unknown): string {
  const e = error as GoogleHttpError;
  const status = e.response?.status;
  const host = googleErrorHost(error);
  const data = e.response?.data as
    | {
        error?:
          | string
          | {
              message?: string;
              status?: string;
              errors?: { reason?: string }[];
            };
        error_description?: string;
      }
    | undefined;
  let reason = '';
  if (typeof data?.error === 'string') {
    // OAuth token endpoint: { error: 'invalid_grant', error_description: '…' }
    reason = [data.error, data.error_description].filter(Boolean).join(': ');
  } else if (data?.error) {
    const why = data.error.errors?.[0]?.reason ?? data.error.status;
    reason = [why, data.error.message].filter(Boolean).join(': ');
  }
  const parts = [status ?? 'network', host, reason || e.message]
    .filter(Boolean)
    .join(' · ');
  return parts.length > 400 ? `${parts.slice(0, 400)}…` : parts;
}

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
  state?: string;
  total?: { currencyCode?: string; units?: string; nanos?: number };
  lineItems?: {
    subscriptionDetails?: {
      servicePeriodStartTime?: string;
      servicePeriodEndTime?: string;
    };
  }[];
}

/** An unknown or unspecified state is not a verdict: asked again later. */
const ORDER_STATES: Record<string, StoreOrder['state']> = {
  PENDING: 'pending',
  PROCESSED: 'paid',
  CANCELED: 'unpaid',
  PENDING_REFUND: 'pending',
  PARTIALLY_REFUNDED: 'refunded',
  REFUNDED: 'refunded',
};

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

  async subscriptionOrder(orderId: string): Promise<StoreOrder | null> {
    let o: PlayOrder;
    try {
      o = await this.request<PlayOrder>(
        `/orders/${encodeURIComponent(orderId)}`,
      );
    } catch (error) {
      if (
        error instanceof ReceiptValidatorError &&
        error.reason === 'invalid_token'
      ) {
        return null;
      }
      throw error;
    }
    const d = o.lineItems?.[0]?.subscriptionDetails;
    return {
      state: ORDER_STATES[o.state ?? ''] ?? 'pending',
      periodStart: d?.servicePeriodStartTime
        ? new Date(d.servicePeriodStartTime)
        : null,
      periodEnd: d?.servicePeriodEndTime
        ? new Date(d.servicePeriodEndTime)
        : null,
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
      // a 400 from the token endpoint is a credentials problem, not a bad purchase token
      if (
        !isTokenEndpointError(error) &&
        (status === 400 || status === 404 || status === 410)
      ) {
        throw new ReceiptValidatorError(
          'invalid_token',
          `Google Play rejected the request (${describeGoogleError(error)})`,
        );
      }
      // 401 / 403 / 5xx / network: retryable, the purchase stays pending on the store
      throw new ReceiptValidatorError(
        'unavailable',
        `Google Play request failed (${describeGoogleError(error)})`,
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
