import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { PlateBid, PlateBidDocument } from '../schemas/plate-bid.schema';
import { PlateBidStatus } from '../types/plate-auction.type';
import { MongoEntity } from '@/types/common.type';

export type CreatePlateBidInput = {
  auctionId: string;
  userId: string;
  amount: number;
  walletDebitTransactionId: string;
  idempotencyKey?: string;
};

@Injectable()
export class PlateBidRepository {
  constructor(
    @InjectModel(PlateBid.name)
    private readonly bidModel: Model<PlateBidDocument>,
  ) {}

  async create(input: CreatePlateBidInput): Promise<PlateBidDocument> {
    const doc = new this.bidModel({
      auctionId: input.auctionId,
      userId: input.userId,
      amount: input.amount,
      status: PlateBidStatus.ACTIVE,
      walletDebitTransactionId: input.walletDebitTransactionId,
      idempotencyKey: input.idempotencyKey,
    });
    return doc.save();
  }

  async findById(id: string): Promise<MongoEntity<PlateBid> | null> {
    return this.bidModel.findById(id).lean();
  }

  async findByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<MongoEntity<PlateBid> | null> {
    return this.bidModel.findOne({ idempotencyKey }).lean();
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

  async findByUserId(
    userId: string,
    limit = 50,
  ): Promise<MongoEntity<PlateBid>[]> {
    return this.bidModel
      .find({ userId })
      .sort({ createdAt: -1 })
      .limit(limit)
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

  async markWon(bidId: string): Promise<MongoEntity<PlateBid> | null> {
    return this.bidModel
      .findOneAndUpdate(
        { _id: bidId, status: PlateBidStatus.ACTIVE },
        { $set: { status: PlateBidStatus.WON } },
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
        { _id: bidId, status: PlateBidStatus.ACTIVE },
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
