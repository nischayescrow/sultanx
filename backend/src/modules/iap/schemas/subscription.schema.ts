import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  SUBSCRIPTION_KINDS,
  type SubscriptionKind,
} from '@/modules/config/keys/subscriptions.schema';
import { IapPlatform } from './iap-purchase.schema';

/**
 * Store state (Play `subscriptionsv2`) plus `revoked`: the current term was
 * refunded (Subscriptions #16), so the perks end at once whatever the store
 * says afterwards.
 */
export enum SubscriptionState {
  ACTIVE = 'active',
  /** Auto-renew off; paid until `expiresAt`. */
  CANCELED = 'canceled',
  /** Renewal payment failed; the store keeps access for the grace period. */
  GRACE = 'grace',
  ON_HOLD = 'on_hold',
  PAUSED = 'paused',
  EXPIRED = 'expired',
  PENDING = 'pending',
  REVOKED = 'revoked',
}

/**
 * States with perks (VIP) / an open vault: paid, or in the store's grace
 * period (Subscriptions #19: VIP perks stay in grace; vault claims bank but
 * pay only once the renewal is paid, see `SubscriptionTerm.awaitingPayment`).
 */
export const ENTITLED_STATES: readonly SubscriptionState[] = [
  SubscriptionState.ACTIVE,
  SubscriptionState.CANCELED,
  SubscriptionState.GRACE,
];

/** BF15: store states whose latest order is paid (grace = the renewal is not). */
export const PAID_STATES: readonly SubscriptionState[] = [
  SubscriptionState.ACTIVE,
  SubscriptionState.CANCELED,
];

/** BF15: store states after a failed payment / stop: no access (#15, #19: account hold = lapse). */
export const LAPSED_STATES: readonly SubscriptionState[] = [
  SubscriptionState.ON_HOLD,
  SubscriptionState.PAUSED,
  SubscriptionState.EXPIRED,
  SubscriptionState.REVOKED,
];

/** Inventory rows a member reward added (removed again on a refund, R16). */
@Schema({ _id: false })
export class SubscriptionRewardRow {
  @Prop({ type: String, required: true })
  field: string;

  @Prop({ type: Number, required: true })
  assetId: number;
}
const SubscriptionRewardRowSchema = SchemaFactory.createForClass(
  SubscriptionRewardRow,
);

/** A member reward granted by one VIP term (Subscriptions #7, #13, #16). */
@Schema({ _id: false })
export class SubscriptionReward {
  /** `car` = season month 1 member car + kit; `accessory` = month 2. */
  @Prop({ type: String, enum: ['car', 'accessory'], required: true })
  kind: 'car' | 'accessory';

  @Prop({ type: String, required: true })
  code: string;

  @Prop({ type: Number, required: true })
  season: number;

  @Prop({ type: [SubscriptionRewardRowSchema], default: [] })
  rows: SubscriptionRewardRow[];

  /** The member car's own car config was made by this grant. */
  @Prop({ type: Boolean, default: false })
  madeConfig: boolean;

  @Prop({ type: Date, required: true })
  grantedAt: Date;

  /** Refunded term: the rows were taken back. */
  @Prop({ type: Date, required: false, default: undefined })
  revokedAt?: Date;
}
const SubscriptionRewardSchema =
  SchemaFactory.createForClass(SubscriptionReward);

/**
 * One paid term = one store order (purchase or renewal). Vault terms carry
 * their instant RG and daily claims (Falcon 6, Royal 30 whatever the month
 * length: Subscriptions #2, #12); VIP terms carry their member rewards.
 */
@Schema({ _id: false })
export class SubscriptionTerm {
  @Prop({ type: String, required: true })
  orderId: string;

  @Prop({ type: Date, required: true })
  startAt: Date;

  @Prop({ type: Date, required: true })
  endAt: Date;

  /** RG on purchase / renewal (Subscriptions #5); 0 for VIP. */
  @Prop({ type: Number, default: 0, min: 0 })
  instantRg: number;

  @Prop({ type: Number, default: 0, min: 0 })
  dailyRg: number;

  /** Daily claims this term grants. */
  @Prop({ type: Number, default: 0, min: 0 })
  claims: number;

  /** Daily claims taken so far (banked days land as one lump: #4). */
  @Prop({ type: Number, default: 0, min: 0 })
  claimed: number;

  @Prop({ type: String, required: false, default: undefined })
  instantTxnId?: string;

  @Prop({ type: Date, required: false, default: undefined })
  lastClaimAt?: Date;

  /** Season (and its month 1 / 2) the term started in: member rewards. */
  @Prop({ type: Number, required: false, default: undefined })
  season?: number;

  @Prop({ type: Number, required: false, default: undefined })
  seasonMonth?: number;

  @Prop({ type: [SubscriptionRewardSchema], default: [] })
  rewards: SubscriptionReward[];

  /** NT-030 / NT-005 receipt written for this term. */
  @Prop({ type: Date, required: false, default: undefined })
  receiptAt?: Date;

  /** Refunded on the store (Subscriptions #16): what it granted was taken back. */
  @Prop({ type: Date, required: false, default: undefined })
  revokedAt?: Date;

  /** RG taken back on the refund (instant + claimed; may take the balance below 0). */
  @Prop({ type: Number, required: false, default: undefined })
  clawbackRg?: number;

  /**
   * BF15 · Subscriptions #19: the store opened this order without the money
   * (renewal in the grace period). Nothing is granted from it (instant RG,
   * daily claims, member rewards, receipt) until the store says it is paid;
   * its days still count, so the claims bank. Rows written before BF15 have
   * no field = paid.
   */
  @Prop({ type: Boolean, required: false, default: undefined })
  awaitingPayment?: boolean;

  /** BF15: when the store confirmed the payment of an order first seen unpaid. */
  @Prop({ type: Date, required: false, default: undefined })
  paidAt?: Date;

  /**
   * BF15: the payment failed (grace ended in account hold / expiry): the
   * order never pays out, unless the store later reports it paid (account
   * hold recovery; the term then restarts at the recovery).
   */
  @Prop({ type: Date, required: false, default: undefined })
  paymentFailedAt?: Date;

  /**
   * BF70 · TC-110: the server missed this order and opened its term later,
   * after the store said it was paid (`settleMissedOrders`).
   */
  @Prop({ type: Date, required: false, default: undefined })
  lateAt?: Date;
}
const SubscriptionTermSchema = SchemaFactory.createForClass(SubscriptionTerm);

/**
 * M19 · One store subscription (platform + purchase token): Falcon Vault,
 * Royal Vault or Sultan's VIP Circle (`vip`, Server & Backend #13). The
 * store is the authority on billing; the server keeps one term per paid
 * order and grants from it exactly once (ledger keys per order / claim
 * range). Kept for the life of the account like purchase records.
 */
@Schema({ collection: 'subscriptions', timestamps: true })
export class Subscription {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, enum: IapPlatform, required: true })
  platform: IapPlatform;

  @Prop({ type: String, required: true })
  purchaseToken: string;

  @Prop({ type: String, required: true })
  productId: string;

  /** falcon · royal · vip. */
  @Prop({ type: String, enum: SUBSCRIPTION_KINDS, required: true })
  kind: SubscriptionKind;

  @Prop({
    type: String,
    enum: SubscriptionState,
    default: SubscriptionState.PENDING,
  })
  state: SubscriptionState;

  @Prop({ type: Boolean, default: false })
  autoRenewing: boolean;

  @Prop({ type: Date, required: true })
  startedAt: Date;

  /** End of the paid (or grace) period, from the store. */
  @Prop({ type: Date, required: true })
  expiresAt: Date;

  @Prop({ type: String, required: false, default: undefined })
  latestOrderId?: string;

  /** The token this one replaced (resubscribe). */
  @Prop({ type: String, required: false, default: undefined })
  linkedPurchaseToken?: string;

  /** A newer token replaced this one: it no longer counts (its banked days do). */
  @Prop({ type: String, required: false, default: undefined })
  replacedByToken?: string;

  @Prop({ type: Date, required: false, default: undefined })
  acknowledgedAt?: Date;

  @Prop({ type: Boolean, default: false })
  isTest: boolean;

  /** USD list price (config) for analytics. */
  @Prop({ type: Number, default: 0 })
  usd: number;

  @Prop({ type: Date, required: false, default: undefined })
  lastSyncedAt?: Date;

  /** BF16: Play store country at purchase (`subscriptionsv2.regionCode`). */
  @Prop({ type: String, required: false, default: undefined })
  regionCode?: string;

  /** NT-005 lapse notice written for the current lapse (cleared on a new term). */
  @Prop({ type: Date, required: false, default: undefined })
  lapseNoticeAt?: Date;

  /**
   * BF70 · TC-110: every order up to the newest one is settled. Missing = the
   * hourly job re-reads this subscription and asks for the orders it missed
   * (rows from before BF70, and orders the store could not answer for yet).
   */
  @Prop({ type: Date, required: false, default: undefined })
  ordersCheckedAt?: Date;

  /** BF70 · TC-110: missed orders the store says were never paid or were refunded. */
  @Prop({ type: [String], default: undefined })
  closedOrders?: string[];

  @Prop({ type: [SubscriptionTermSchema], default: [] })
  terms: SubscriptionTerm[];

  createdAt: Date;
  updatedAt: Date;
}

export type SubscriptionDocument = HydratedDocument<Subscription>;
export const SubscriptionSchema = SchemaFactory.createForClass(Subscription);

SubscriptionSchema.index(
  { platform: 1, purchaseToken: 1 },
  { name: 'subscription_platform_token_unique', unique: true },
);
SubscriptionSchema.index(
  { userId: 1, kind: 1, expiresAt: -1 },
  { name: 'subscription_user_kind_expires' },
);
SubscriptionSchema.index(
  { 'terms.orderId': 1 },
  { name: 'subscription_term_order' },
);
SubscriptionSchema.index(
  { state: 1, expiresAt: 1 },
  { name: 'subscription_state_expires' },
);

/**
 * LOB-06 lobby offer card per Captain (Subscriptions #11; Onboarding #5):
 * from Match 20, after a win, at most once per 7 days, never after a loss;
 * dismiss = 14 days quiet; alternates Vaults / VIP.
 */
@Schema({ collection: 'subscription_cards', timestamps: true })
export class SubscriptionCard {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  /** When a card was last shown (the 7-day spacing). */
  @Prop({ type: Date, default: null })
  shownAt: Date | null;

  /** The win the card was shown after: the same post-win lobby keeps it. */
  @Prop({ type: String, default: null })
  shownForMatchId: string | null;

  /** The card shown last (`vaults` / `vip`): the next one is the other. */
  @Prop({ type: String, enum: ['vaults', 'vip', null], default: null })
  lastKind: 'vaults' | 'vip' | null;

  @Prop({ type: Date, default: null })
  dismissedUntil: Date | null;

  createdAt: Date;
  updatedAt: Date;
}

export type SubscriptionCardDocument = HydratedDocument<SubscriptionCard>;
export const SubscriptionCardSchema =
  SchemaFactory.createForClass(SubscriptionCard);

SubscriptionCardSchema.index(
  { userId: 1 },
  { name: 'subscription_card_user_unique', unique: true },
);
