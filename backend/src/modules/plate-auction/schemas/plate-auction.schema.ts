import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  PlateAuctionCloseReason,
  PlateAuctionKind,
  PlateAuctionStatus,
} from '../types/plate-auction.type';

/**
 * A Crown plate auction (Number Plate Economy #10–#19, #31; M20). One plate
 * ID (country + code + number, or a name), bid in RG with Max bid; the
 * winner owns the plate permanently and it is never auctioned again. A plate
 * with no bids goes back to the Crown pool for a later batch.
 */
@Schema({ collection: 'plate_auctions', timestamps: true })
export class PlateAuction {
  /** Plate ID key `UAE:A:7` (see plates/plate-id.ts). */
  @Prop({ type: String, required: true })
  plateKey: string;

  @Prop({ type: String, required: true })
  country: string;

  @Prop({ type: String, default: '' })
  code: string;

  @Prop({ type: String, required: true })
  number: string;

  @Prop({ type: String, required: true })
  display: string;

  /** `two_digit` = #31 batch rules; `crown` = #13–#15 (incl. code A 10–99). */
  @Prop({ type: String, enum: PlateAuctionKind, required: true })
  kind: PlateAuctionKind;

  /** Live-ops release batch (#12). */
  @Prop({ type: String, default: null })
  batchId: string | null;

  @Prop({
    type: String,
    enum: PlateAuctionStatus,
    default: PlateAuctionStatus.SCHEDULED,
  })
  status: PlateAuctionStatus;

  @Prop({ type: Date, required: true })
  startsAt: Date;

  @Prop({ type: Date, required: true })
  endsAt: Date;

  /** Until then only VIP members may bid (#17, 2 h). */
  @Prop({ type: Date, required: true })
  vipUntil: Date;

  @Prop({ type: String, default: 'RG' })
  currency: string;

  /** Opening bid = reserve (1,000 RG; 500 RG for 2-digit batches). */
  @Prop({ type: Number, required: true, min: 1 })
  minBid: number;

  @Prop({ type: Number, required: true, min: 1 })
  bidIncrement: number;

  /** Late-bid window = extension (+2 min, #15). */
  @Prop({ type: Number, required: true, min: 0 })
  antiSnipeExtensionMs: number;

  /** Current price: one step above the second-highest max, capped by the leader's max. */
  @Prop({ type: Number, default: 0, min: 0 })
  currentHighestBid: number;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  currentHighestBidderId: Types.ObjectId | null;

  @Prop({ type: Number, default: 0, min: 0 })
  bidCount: number;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  winnerUserId: Types.ObjectId | null;

  @Prop({ type: Number, default: null })
  finalPrice: number | null;

  @Prop({ type: Boolean, default: false })
  reserveMet: boolean;

  @Prop({ type: String, enum: PlateAuctionCloseReason, default: null })
  closeReason: PlateAuctionCloseReason | null;

  /** NT-018 "closes in 1 hour" sent. */
  @Prop({ type: Date, default: null })
  endingNotifiedAt: Date | null;

  /** Captains who tapped Remind me on an upcoming auction (STO-24). */
  @Prop({ type: [SchemaTypes.ObjectId], default: [] })
  reminders: Types.ObjectId[];

  /** Failed close attempts; the cron stops at maxCloseAttempts. */
  @Prop({ type: Number, default: 0, min: 0 })
  closeAttempts: number;

  @Prop({ type: String, default: null })
  lastCloseError: string | null;

  @Prop({ type: String, default: null })
  createdBy: string | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type PlateAuctionDocument = HydratedDocument<PlateAuction>;
export const PlateAuctionSchema = SchemaFactory.createForClass(PlateAuction);

PlateAuctionSchema.index({ status: 1, endsAt: 1 });
PlateAuctionSchema.index({ status: 1, startsAt: 1 });
PlateAuctionSchema.index({ status: 1, kind: 1, currentHighestBidderId: 1 });
// One open auction per plate ID; a closed one with no bids may run again later.
PlateAuctionSchema.index(
  { plateKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: [PlateAuctionStatus.SCHEDULED, PlateAuctionStatus.LIVE] },
    },
  },
);
