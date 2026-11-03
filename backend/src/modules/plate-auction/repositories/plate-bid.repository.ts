import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { PlateBid, PlateBidDocument } from '../schemas/plate-bid.schema';
import { PlateBidStatus } from '../types/plate-auction.type';
import { MongoEntity } from '@/types/common.type';
import { EXPORT_SECTION_LIMIT } from '@/common/mongo/account-export';

export type CreatePendingPlateBidInput = {
  auctionId: string;
  userId: string;
  amount: number;
  idempotencyKey?: string;
};

@Injectable()
export class PlateBidRepository {
  constructor(
    @InjectModel(PlateBid.name)
    private readonly bidModel: Model<PlateBidDocument>,
  ) {}

  /**
   * Reserves a bid before any RG moves. The unique idempotencyKey index makes
   * a duplicate submit fail here (E11000) instead of after the debit.
   */
  async createPending(
    input: CreatePendingPlateBidInput,
  ): Promise<PlateBidDocument> {
    const doc = new this.bidModel({
      auctionId: input.auctionId,
      userId: input.userId,
      amount: input.amount,
      status: PlateBidStatus.PENDING,
      idempotencyKey: input.idempotencyKey,
    });
    return doc.save();
  }

  /** PENDING → ACTIVE once the RG debit for this bid has succeeded. */
  async markActive(
    bidId: string,
    walletDebitTransactionId: string,
  ): Promise<MongoEntity<PlateBid> | null> {
    return this.bidModel
      .findOneAndUpdate(
        { _id: bidId, status: PlateBidStatus.PENDING },
        {
          $set: { status: PlateBidStatus.ACTIVE, walletDebitTransactionId },
        },
        { returnDocument: 'after' },
      )
      .lean();
  }

  /** Drops a reservation whose debit never happened (frees the key for retry). */
  async deletePending(bidId: string): Promise<void> {
    await this.bidModel.deleteOne({
      _id: bidId,
      status: PlateBidStatus.PENDING,
    });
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

  /** Bids that may still hold escrowed RG (used by the close sweep). */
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

  async findByUserId(
    userId: string,
    limit = 50,
  ): Promise<MongoEntity<PlateBid>[]> {
    return this.bidModel
      .find({ userId, status: { $ne: PlateBidStatus.PENDING } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
  }

  /**
   * ACTIVE → OUTBID. walletRefundTransactionId is omitted when the bid was
   * superseded by the same user's raise (its escrow rolled into the new bid).
   */
  async markOutbid(
    bidId: string,
    walletRefundTransactionId?: string,
  ): Promise<MongoEntity<PlateBid> | null> {
    return this.bidModel
      .findOneAndUpdate(
        { _id: bidId, status: PlateBidStatus.ACTIVE },
        {
          $set: {
            status: PlateBidStatus.OUTBID,
            ...(walletRefundTransactionId ? { walletRefundTransactionId } : {}),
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

  /** SET-14 export hook: newest first, one past the cap so a cut shows. */
  findForExport(userId: string): Promise<unknown[]> {
    return this.bidModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ _id: -1 })
      .limit(EXPORT_SECTION_LIMIT + 1)
      .lean<unknown[]>()
      .exec();
  }
}
