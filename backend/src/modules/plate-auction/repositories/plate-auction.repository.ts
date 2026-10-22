import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  PlateAuction,
  PlateAuctionDocument,
} from '../schemas/plate-auction.schema';
import {
  PlateAuctionStatus,
  PlateAuctionCloseReason,
} from '../types/plate-auction.type';
import { MongoEntity } from '@/types/common.type';
import { CreatePlateAuctionDto } from '../dto/plate-auction.dto';
import { PLATE_AUCTION_DEFAULTS } from '../constants/plate-auction.constants';

export type CreatePlateAuctionInput = CreatePlateAuctionDto & {
  seasonId: number;
  startsAt: Date;
  endsAt: Date;
};

@Injectable()
export class PlateAuctionRepository {
  constructor(
    @InjectModel(PlateAuction.name)
    private readonly auctionModel: Model<PlateAuctionDocument>,
  ) {}

  async create(input: CreatePlateAuctionInput): Promise<PlateAuctionDocument> {
    const doc = new this.auctionModel({
      plateAssetId: input.plateAssetId,
      seasonId: input.seasonId,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      reservePrice: input.reservePrice ?? PLATE_AUCTION_DEFAULTS.reservePriceRg,
      minBid: input.minBid ?? PLATE_AUCTION_DEFAULTS.minBidRg,
      bidIncrement: input.bidIncrement ?? PLATE_AUCTION_DEFAULTS.bidIncrementRg,
      status:
        input.startsAt <= new Date()
          ? PlateAuctionStatus.LIVE
          : PlateAuctionStatus.SCHEDULED,
    });
    return doc.save();
  }

  async findById(id: string): Promise<MongoEntity<PlateAuction>> {
    const doc = await this.auctionModel.findById(id).lean();
    if (!doc) {
      throw new NotFoundException('Plate auction not found!');
    }
    return doc;
  }

  async findLive(): Promise<MongoEntity<PlateAuction>[]> {
    return this.auctionModel
      .find({ status: PlateAuctionStatus.LIVE })
      .sort({ endsAt: 1 })
      .lean();
  }

  async findScheduledToOpen(
    asOf: Date = new Date(),
  ): Promise<MongoEntity<PlateAuction>[]> {
    return this.auctionModel
      .find({
        status: PlateAuctionStatus.SCHEDULED,
        startsAt: { $lte: asOf },
      })
      .lean();
  }

  async findLiveToClose(
    asOf: Date = new Date(),
  ): Promise<MongoEntity<PlateAuction>[]> {
    return this.auctionModel
      .find({
        status: PlateAuctionStatus.LIVE,
        endsAt: { $lte: asOf },
        // $not/$gte also matches docs created before closeAttempts existed.
        closeAttempts: {
          $not: { $gte: PLATE_AUCTION_DEFAULTS.maxCloseAttempts },
        },
      })
      .lean();
  }

  async markLive(id: string): Promise<MongoEntity<PlateAuction> | null> {
    return this.auctionModel
      .findOneAndUpdate(
        { _id: id, status: PlateAuctionStatus.SCHEDULED },
        { $set: { status: PlateAuctionStatus.LIVE } },
        { returnDocument: 'after' },
      )
      .lean();
  }

  async applyLeadingBid(
    id: string,
    params: {
      amount: number;
      bidderUserId: string;
      leadingBidId: string;
      endsAt?: Date;
      /** Leader the caller validated against; null when there was none. */
      expectedLeadingBidId: Types.ObjectId | string | null;
    },
  ): Promise<MongoEntity<PlateAuction> | null> {
    const update: Record<string, unknown> = {
      currentHighestBid: params.amount,
      currentHighestBidderId: params.bidderUserId,
      currentLeadingBidId: params.leadingBidId,
    };

    if (params.endsAt) {
      update.endsAt = params.endsAt;
    }

    return this.auctionModel
      .findOneAndUpdate(
        {
          _id: id,
          status: PlateAuctionStatus.LIVE,
          endsAt: { $gt: new Date() },
          // Compare-and-swap: only replace the leader the caller validated,
          // and never let a lower bid overwrite a higher one.
          currentLeadingBidId: params.expectedLeadingBidId,
          currentHighestBid: { $lt: params.amount },
        },
        {
          $set: update,
          $inc: { bidCount: 1 },
        },
        { returnDocument: 'after' },
      )
      .lean();
  }

  async recordCloseFailure(
    id: string,
    message: string,
  ): Promise<MongoEntity<PlateAuction> | null> {
    return this.auctionModel
      .findOneAndUpdate(
        { _id: id, status: PlateAuctionStatus.LIVE },
        {
          $inc: { closeAttempts: 1 },
          $set: { lastCloseError: message.slice(0, 500) },
        },
        { returnDocument: 'after' },
      )
      .lean();
  }

  /** SCHEDULED/LIVE → CANCELLED (admin cancel); null when already ended. */
  async cancelAuction(id: string): Promise<MongoEntity<PlateAuction> | null> {
    return this.auctionModel
      .findOneAndUpdate(
        {
          _id: id,
          status: {
            $in: [PlateAuctionStatus.SCHEDULED, PlateAuctionStatus.LIVE],
          },
        },
        {
          $set: {
            status: PlateAuctionStatus.CANCELLED,
            closeReason: PlateAuctionCloseReason.CANCELLED,
          },
        },
        { returnDocument: 'after' },
      )
      .lean();
  }

  async closeAuction(
    id: string,
    params: {
      winnerUserId?: string | null;
      finalPrice?: number | null;
      reserveMet: boolean;
      closeReason: PlateAuctionCloseReason;
    },
  ): Promise<MongoEntity<PlateAuction> | null> {
    return this.auctionModel
      .findOneAndUpdate(
        { _id: id, status: PlateAuctionStatus.LIVE },
        {
          $set: {
            status: PlateAuctionStatus.CLOSED,
            winnerUserId: params.winnerUserId ?? null,
            finalPrice: params.finalPrice ?? null,
            reserveMet: params.reserveMet,
            closeReason: params.closeReason,
          },
        },
        { returnDocument: 'after' },
      )
      .lean();
  }
}
