import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { PlateBidStatus } from '../types/plate-auction.type';

@Schema({
  collection: 'plate_bids',
  timestamps: { createdAt: true, updatedAt: false },
})
export class PlateBid {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'PlateAuction',
    required: true,
    index: true,
  })
  auctionId: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId: Types.ObjectId;

  @Prop({ type: Number, required: true, min: 1 })
  amount: number;

  @Prop({
    type: String,
    enum: PlateBidStatus,
    default: PlateBidStatus.ACTIVE,
    index: true,
  })
  status: PlateBidStatus;

  @Prop({ type: String, required: false, default: undefined })
  walletDebitTransactionId?: string;

  @Prop({ type: String, required: false, default: undefined })
  walletRefundTransactionId?: string;

  @Prop({ type: String, required: false, default: undefined })
  idempotencyKey?: string;

  createdAt: Date;
}

export type PlateBidDocument = HydratedDocument<PlateBid>;

export const PlateBidSchema = SchemaFactory.createForClass(PlateBid);

PlateBidSchema.index({ auctionId: 1, createdAt: -1 });
PlateBidSchema.index(
  { idempotencyKey: 1 },
  { unique: true, sparse: true },
);
PlateBidSchema.index(
  { auctionId: 1, userId: 1, status: 1 },
);
