import type { IapPurchaseStatus } from '../schemas/iap-purchase.schema';

/** One STO-14 pack card. The price comes from the billing SDK (store-localised). */
export interface IapPackView {
  id: string;
  /** Handful · Pouch · Sack · Chest · Hoard · Treasury. */
  name: string;
  productId: string;
  /** RG of the pack (the largest element on the card). */
  rg: number;
  /** Bonus vs base: 0 = 'Base', else '+N%'. */
  bonusPct: number;
  flag: 'popular' | 'best_value' | null;
  /** VIP +10 % RG (STO-14e); 0 for non-members. */
  vipBonusRg: number;
}

/** GET /iap/packs. */
export interface IapPacksView {
  store: 'google_play';
  /** False → STO-14b guest gate (link before buying). */
  accountLinked: boolean;
  /** Sultan's VIP Circle member (M19; false until then). */
  vip: boolean;
  vipBonusPct: number;
  /** Pass to the billing flow (Google obfuscatedAccountId); null for guests. */
  obfuscatedAccountId: string | null;
  packs: IapPackView[];
}

/** POST /iap/google/verify. */
export interface IapVerifyView {
  purchaseId: string;
  productId: string;
  packId: string;
  status: IapPurchaseStatus;
  rg: number;
  vipBonusRg: number;
  /** RG this purchase added (rg + vipBonusRg); 0 while pending. */
  rgGranted: number;
  balances: { rc: number; rg: number };
  /** True when this token was granted before (safe retry: nothing new). */
  replayed: boolean;
}

/** Play RTDN voidedPurchaseNotification.productType. */
export enum RtdnVoidedProductType {
  SUBSCRIPTION = 1,
  ONE_TIME = 2,
}

/** The JSON inside a Pub/Sub push message's base64 `data` (Play RTDN). */
export interface RtdnDeveloperNotification {
  version?: string;
  packageName?: string;
  eventTimeMillis?: string;
  subscriptionNotification?: {
    notificationType: number;
    purchaseToken: string;
    subscriptionId?: string;
  };
  voidedPurchaseNotification?: {
    purchaseToken: string;
    orderId?: string;
    productType?: RtdnVoidedProductType;
    refundType?: number;
  };
  oneTimeProductNotification?: {
    notificationType: number;
    purchaseToken: string;
    sku?: string;
  };
  testNotification?: { version?: string };
}

/** Pub/Sub push request body. */
export interface PubSubPushBody {
  message?: {
    data?: string;
    messageId?: string;
    message_id?: string;
    publishTime?: string;
    attributes?: Record<string, string>;
  };
  subscription?: string;
}

/** M18b · `GET /iap/admin/review-flags`: a Captain flagged for human review (2+ refunds in 90 days). */
export interface IapReviewFlagView {
  userId: string;
  playerId: string | null;
  status: string;
  reason: string;
  refunds90d: number;
  purchaseIds: string[];
  flaggedAt: string;
  lastRefundAt: string;
}
