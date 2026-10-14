import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  PlateAuction,
  PlateAuctionDocument,
} from '../schemas/plate-auction.schema';
import {
  PlateAuctionCloseReason,
  PlateAuctionStatus,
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
      reservePrice:
        input.reservePrice ?? PLATE_AUCTION_DEFAULTS.reservePriceRg,
      minBid: input.minBid ?? PLATE_AUCTION_DEFAULTS.minBidRg,
      bidIncrement:
        input.bidIncrement ?? PLATE_AUCTION_DEFAULTS.bidIncrementRg,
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

  async findAll(
    limit = 10,
    page = 0,
  ): Promise<{ data: MongoEntity<PlateAuction>[]; total: number }> {
    const skip = page * limit;
    const [data, total] = await Promise.all([
      this.auctionModel
        .find({})
        .sort({ createdAt: -1 })
        .limit(limit)
        .skip(skip)
        .lean(),
      this.auctionModel.countDocuments({}),
    ]);
    return { data, total };
  }

  async updateScheduled(
    id: string,
    update: Record<string, unknown>,
  ): Promise<MongoEntity<PlateAuction> | null> {
    return this.auctionModel
      .findOneAndUpdate(
        { _id: id, status: PlateAuctionStatus.SCHEDULED, bidCount: 0 },
        { $set: update },
        { returnDocument: 'after' },
      )
      .lean();
  }

  async deleteIfNoBids(id: string): Promise<MongoEntity<PlateAuction> | null> {
    return this.auctionModel
      .findOneAndDelete({
        _id: id,
        status: {
          $in: [
            PlateAuctionStatus.SCHEDULED,
            PlateAuctionStatus.CLOSED,
            PlateAuctionStatus.CANCELLED,
          ],
        },
        bidCount: 0,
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

  async cancelAuction(id: string): Promise<MongoEntity<PlateAuction> | null> {
    return this.auctionModel
      .findOneAndUpdate(
        {
          _id: id,
          status: { $in: [PlateAuctionStatus.SCHEDULED, PlateAuctionStatus.LIVE] },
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
}
