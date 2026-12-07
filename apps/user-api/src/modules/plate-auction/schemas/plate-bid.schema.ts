import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { PlateBidStatus, PlateEscrowStatus } from '../types/plate-auction.type';

/**
 * One bid action (a plain bid or a Max bid) and the bid feed row (STO-25).
 * `amount` is the Captain's max after this action; `delta` the RG this
 * action moved into escrow; `priceAfter` the auction price it left.
 * `autoUserId` / `autoPrice`: the other Captain's auto-bid (Max bid) this
 * action set off and the price it reached; the feed shows it as its own row.
 */
@Schema({
  collection: 'plate_bids',
  timestamps: { createdAt: true, updatedAt: false },
})
export class PlateBid {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'PlateAuction', required: true })
  auctionId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: Number, required: true, min: 1 })
  amount: number;

  @Prop({ type: Number, default: 0, min: 0 })
  delta: number;

  @Prop({ type: Number, default: 0, min: 0 })
  priceAfter: number;

  /** This Captain led after the action. */
  @Prop({ type: Boolean, default: false })
  leading: boolean;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  autoUserId?: Types.ObjectId | null;

  @Prop({ type: Number, default: 0, min: 0 })
  autoPrice?: number;

  @Prop({
    type: String,
    enum: PlateBidStatus,
    default: PlateBidStatus.PENDING,
  })
  status: PlateBidStatus;

  @Prop({ type: String, default: undefined })
  walletDebitTransactionId?: string;

  /** Pre-M20 rows only (refunds now live on the escrow). */
  @Prop({ type: String, default: undefined })
  walletRefundTransactionId?: string;

  @Prop({ type: String, default: undefined })
  idempotencyKey?: string;

  createdAt: Date;
}

export type PlateBidDocument = HydratedDocument<PlateBid>;
export const PlateBidSchema = SchemaFactory.createForClass(PlateBid);

PlateBidSchema.index({ auctionId: 1, createdAt: -1 });
PlateBidSchema.index({ userId: 1, createdAt: -1 });
PlateBidSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });

/**
 * A Captain's escrow in one auction (#14, #16): the full max is held; the
 * winner pays the closing price and gets the rest back at close; every
 * other escrow is refunded in full at close.
 */
@Schema({ collection: 'plate_escrows', timestamps: true })
export class PlateEscrow {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'PlateAuction', required: true })
  auctionId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  /** Max bid (the system bids for the Captain up to it). */
  @Prop({ type: Number, required: true, min: 0 })
  max: number;

  /** RG held now (= max while live). */
  @Prop({ type: Number, required: true, min: 0 })
  escrowed: number;

  /** When this max was set: the earlier of two equal maxes leads. */
  @Prop({ type: Date, required: true })
  setAt: Date;

  @Prop({
    type: String,
    enum: PlateEscrowStatus,
    default: PlateEscrowStatus.ACTIVE,
  })
  status: PlateEscrowStatus;

  /** Winner: RG kept (the closing price). */
  @Prop({ type: Number, default: null })
  paid: number | null;

  /** RG returned at close. */
  @Prop({ type: Number, default: null })
  refunded: number | null;

  @Prop({ type: String, default: null })
  refundTransactionId: string | null;

  /** Winner: when the STO-26 win popup was seen (once per Captain, any device). */
  @Prop({ type: Date, default: null })
  winSeenAt: Date | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type PlateEscrowDocument = HydratedDocument<PlateEscrow>;
export const PlateEscrowSchema = SchemaFactory.createForClass(PlateEscrow);

PlateEscrowSchema.index({ auctionId: 1, userId: 1 }, { unique: true });
PlateEscrowSchema.index({ userId: 1, updatedAt: -1 });
PlateEscrowSchema.index({ auctionId: 1, status: 1 });
