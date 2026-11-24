import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum IapReviewFlagStatus {
  /** Waiting for a human (Support / admin). */
  OPEN = 'open',
}

/** Why the account was flagged. */
export enum IapReviewReason {
  /** 2 or more RG pack refunds within 90 days (Ashish 2026-11-23). */
  REFUNDS_90D = 'refunds_90d',
}

/**
 * M18b anti-fraud: one row per Captain flagged for human review (Ashish
 * 2026-11-23: 2+ refunds in 90 days). Internal only; the player sees no
 * change. Each flag also writes an admin audit row.
 */
@Schema({ collection: 'iap_review_flags', timestamps: true })
export class IapReviewFlag {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({
    type: String,
    enum: IapReviewFlagStatus,
    default: IapReviewFlagStatus.OPEN,
  })
  status: IapReviewFlagStatus;

  @Prop({ type: String, enum: IapReviewReason, required: true })
  reason: IapReviewReason;

  /** Refunds in the 90 days before the latest one (incl. it). */
  @Prop({ type: Number, required: true, min: 0 })
  refunds90d: number;

  /** The refunded purchase records (`iap_purchases`) that counted. */
  @Prop({ type: [SchemaTypes.ObjectId], default: [] })
  purchaseIds: Types.ObjectId[];

  @Prop({ type: Date, required: true })
  flaggedAt: Date;

  @Prop({ type: Date, required: true })
  lastRefundAt: Date;

  createdAt: Date;
  updatedAt: Date;
}

export type IapReviewFlagDocument = HydratedDocument<IapReviewFlag>;
export const IapReviewFlagSchema = SchemaFactory.createForClass(IapReviewFlag);

IapReviewFlagSchema.index(
  { userId: 1 },
  { name: 'iap_review_flag_user_unique', unique: true },
);
IapReviewFlagSchema.index(
  { status: 1, lastRefundAt: -1 },
  { name: 'iap_review_flag_status_last' },
);
