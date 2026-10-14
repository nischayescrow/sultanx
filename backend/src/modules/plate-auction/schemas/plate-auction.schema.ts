import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  PlateAuctionCloseReason,
  PlateAuctionStatus,
} from '../types/plate-auction.type';
import { PLATE_AUCTION_DEFAULTS } from '../constants/plate-auction.constants';

@Schema({
  collection: 'plate_auctions',
  timestamps: true,
})
export class PlateAuction {
  @Prop({ type: Number, required: true, index: true })
  plateAssetId: number;

  @Prop({ type: Number, required: true, index: true })
  seasonId: number;

  @Prop({
    type: String,
    enum: PlateAuctionStatus,
    default: PlateAuctionStatus.SCHEDULED,
    index: true,
  })
  status: PlateAuctionStatus;

  @Prop({ type: Date, required: true, index: true })
  startsAt: Date;

  @Prop({ type: Date, required: true, index: true })
  endsAt: Date;

  @Prop({ type: String, default: PLATE_AUCTION_DEFAULTS.currency })
  currency: string;

  @Prop({ type: Number, default: PLATE_AUCTION_DEFAULTS.minBidRg, min: 1 })
  minBid: number;

  @Prop({
    type: Number,
    default: PLATE_AUCTION_DEFAULTS.bidIncrementRg,
    min: 1,
  })
  bidIncrement: number;

  @Prop({
    type: Number,
    default: PLATE_AUCTION_DEFAULTS.reservePriceRg,
    min: 0,
  })
  reservePrice: number;

  @Prop({
    type: Number,
    default: PLATE_AUCTION_DEFAULTS.antiSnipeExtensionMs,
    min: 0,
  })
  antiSnipeExtensionMs: number;

  @Prop({ type: Number, default: 0, min: 0 })
  currentHighestBid: number;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: false,
    default: null,
  })
  currentHighestBidderId?: Types.ObjectId | null;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'PlateBid',
    required: false,
    default: null,
  })
  currentLeadingBidId?: Types.ObjectId | null;

  @Prop({ type: Number, default: 0, min: 0 })
  bidCount: number;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: false,
    default: null,
  })
  winnerUserId?: Types.ObjectId | null;

  @Prop({ type: Number, required: false, default: null })
  finalPrice?: number | null;

  @Prop({ type: Boolean, default: false })
  reserveMet: boolean;

  @Prop({
    type: String,
    enum: PlateAuctionCloseReason,
    required: false,
    default: null,
  })
  closeReason?: PlateAuctionCloseReason | null;

  /** Failed close attempts; DriftGame's cron stops retrying at maxCloseAttempts. */
  @Prop({ type: Number, default: 0, min: 0 })
  closeAttempts: number;

  @Prop({ type: String, required: false, default: null })
  lastCloseError?: string | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type PlateAuctionDocument = HydratedDocument<PlateAuction>;
export const PlateAuctionSchema = SchemaFactory.createForClass(PlateAuction);

PlateAuctionSchema.index({ status: 1, endsAt: 1 });
PlateAuctionSchema.index({ status: 1, startsAt: 1 });
PlateAuctionSchema.index(
  { plateAssetId: 1, seasonId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: [PlateAuctionStatus.SCHEDULED, PlateAuctionStatus.LIVE] },
    },
  },
);
