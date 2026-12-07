import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum IapPlatform {
  GOOGLE = 'google',
}

export enum IapPurchaseStatus {
  /** Validated and recorded; the RG grant is not finished (the next verify finishes it). */
  PENDING = 'pending',
  GRANTED = 'granted',
  /** Refunded / charged back / revoked on the store; RG taken back. */
  REFUNDED = 'refunded',
}

/**
 * One real-money purchase token (M18). The unique (platform, token) pair and
 * the ledger idempotency key `iap:<platform>:<token>` make the RG grant
 * happen exactly once, however often the client retries. Kept for the life
 * of the account (Legal #3: purchase records stay, without identity).
 */
@Schema({ collection: 'iap_purchases', timestamps: true })
export class IapPurchase {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, enum: IapPlatform, required: true })
  platform: IapPlatform;

  @Prop({ type: String, required: true })
  purchaseToken: string;

  @Prop({ type: String, required: true })
  productId: string;

  /** Pack id from the `iap` config at purchase time. */
  @Prop({ type: String, required: true })
  packId: string;

  @Prop({ type: String, required: false, default: undefined })
  orderId?: string;

  @Prop({
    type: String,
    enum: IapPurchaseStatus,
    default: IapPurchaseStatus.PENDING,
  })
  status: IapPurchaseStatus;

  /** RG of the pack. */
  @Prop({ type: Number, required: true, min: 0 })
  rg: number;

  /** Sultan's VIP Circle +10 % (0 until M19). */
  @Prop({ type: Number, default: 0, min: 0 })
  vipBonusRg: number;

  /** USD list price (config) for analytics. */
  @Prop({ type: Number, default: 0 })
  usd: number;

  /** The Captain's first validated purchase (EV-006 `is_first`). */
  @Prop({ type: Boolean, default: false })
  isFirst: boolean;

  @Prop({ type: Boolean, default: false })
  isTest: boolean;

  @Prop({ type: String, required: false, default: undefined })
  walletTransactionId?: string;

  @Prop({ type: Date, required: false, default: undefined })
  grantedAt?: Date;

  /** Acknowledged on the store (Play refunds unacknowledged purchases after 3 days). */
  @Prop({ type: Date, required: false, default: undefined })
  acknowledgedAt?: Date;

  @Prop({ type: Date, required: false, default: undefined })
  refundedAt?: Date;

  /**
   * RG taken back on the refund: the pack's full RG (M18b, Ashish
   * 2026-11-23), even when it was spent, so the RG balance may go negative.
   */
  @Prop({ type: Number, required: false, default: undefined })
  clawbackRg?: number;

  /**
   * M18 only (refunds capped at the balance): RG that was not taken back.
   * M18b no longer writes it (old rows only).
   */
  @Prop({ type: Number, required: false, default: undefined })
  owedRg?: number;

  createdAt: Date;
  updatedAt: Date;
}

export type IapPurchaseDocument = HydratedDocument<IapPurchase>;
export const IapPurchaseSchema = SchemaFactory.createForClass(IapPurchase);

IapPurchaseSchema.index(
  { platform: 1, purchaseToken: 1 },
  { name: 'iap_purchase_platform_token_unique', unique: true },
);
IapPurchaseSchema.index(
  { userId: 1, status: 1, createdAt: -1 },
  { name: 'iap_purchase_user_status_created' },
);
