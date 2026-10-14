import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { PlateBid, PlateBidDocument } from '../schemas/plate-bid.schema';
import { PlateBidStatus } from '../types/plate-auction.type';
import { MongoEntity } from '@/types/common.type';

@Injectable()
export class PlateBidRepository {
  constructor(
    @InjectModel(PlateBid.name)
    private readonly bidModel: Model<PlateBidDocument>,
  ) {}

  async findById(id: string): Promise<MongoEntity<PlateBid> | null> {
    return this.bidModel.findById(id).lean();
  }

  async findByAuctionId(
    auctionId: string,
    limit = 50,
  ): Promise<MongoEntity<PlateBid>[]> {
    return this.bidModel
      .find({ auctionId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
  }

  /** Bids still holding (or possibly holding) escrowed RG. */
  async findUnresolvedByAuctionId(
    auctionId: string,
  ): Promise<MongoEntity<PlateBid>[]> {
    return this.bidModel
      .find({
        auctionId,
        status: { $in: [PlateBidStatus.PENDING, PlateBidStatus.ACTIVE] },
      })
      .lean();
  }

  async deletePending(bidId: string): Promise<void> {
    await this.bidModel.deleteOne({
      _id: bidId,
      status: PlateBidStatus.PENDING,
    });
  }

  async markWon(bidId: string): Promise<MongoEntity<PlateBid> | null> {
    return this.bidModel
      .findOneAndUpdate(
        { _id: bidId, status: PlateBidStatus.ACTIVE },
        { $set: { status: PlateBidStatus.WON } },
        { returnDocument: 'after' },
      )
      .lean();
  }

  async markOutbid(
    bidId: string,
    walletRefundTransactionId: string,
  ): Promise<MongoEntity<PlateBid> | null> {
    return this.bidModel
      .findOneAndUpdate(
        { _id: bidId, status: PlateBidStatus.ACTIVE },
        {
          $set: {
            status: PlateBidStatus.OUTBID,
            walletRefundTransactionId,
          },
        },
        { returnDocument: 'after' },
      )
      .lean();
  }

  async markRefunded(
    bidId: string,
    walletRefundTransactionId: string,
  ): Promise<MongoEntity<PlateBid> | null> {
    return this.bidModel
      .findOneAndUpdate(
        {
          _id: bidId,
          status: { $in: [PlateBidStatus.PENDING, PlateBidStatus.ACTIVE] },
        },
        {
          $set: {
            status: PlateBidStatus.REFUNDED,
            walletRefundTransactionId,
          },
        },
        { returnDocument: 'after' },
      )
      .lean();
  }
}
