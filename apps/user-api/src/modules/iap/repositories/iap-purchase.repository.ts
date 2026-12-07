import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import {
  IapPlatform,
  IapPurchase,
  IapPurchaseDocument,
  IapPurchaseStatus,
} from '../schemas/iap-purchase.schema';
import { MongoEntity } from '@/types/common.type';

export type IapPurchaseRow = MongoEntity<IapPurchase>;

export type IapPurchaseCreate = Pick<
  IapPurchase,
  | 'platform'
  | 'purchaseToken'
  | 'productId'
  | 'packId'
  | 'orderId'
  | 'rg'
  | 'vipBonusRg'
  | 'usd'
  | 'isFirst'
  | 'isTest'
> & { userId: string };

@Injectable()
export class IapPurchaseRepository {
  constructor(
    @InjectModel(IapPurchase.name)
    private readonly model: Model<IapPurchaseDocument>,
  ) {}

  async findByToken(
    platform: IapPlatform,
    purchaseToken: string,
    session?: ClientSession,
  ): Promise<IapPurchaseRow | null> {
    return this.model
      .findOne({ platform, purchaseToken })
      .session(session ?? null)
      .lean<IapPurchaseRow>();
  }

  /** Inserts a PENDING record; null when the token was recorded first elsewhere. */
  async createPending(data: IapPurchaseCreate): Promise<IapPurchaseRow | null> {
    try {
      const doc = await this.model.create({
        ...data,
        userId: new Types.ObjectId(data.userId),
        status: IapPurchaseStatus.PENDING,
      });
      return doc.toObject();
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) return null;
      throw error;
    }
  }

  async update(
    id: string,
    patch: Partial<IapPurchase>,
    session?: ClientSession,
  ): Promise<IapPurchaseRow | null> {
    return this.model
      .findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after' })
      .session(session ?? null)
      .lean<IapPurchaseRow>();
  }

  /** Granted purchases among these tokens (refund candidates). */
  async findGrantedByTokens(
    platform: IapPlatform,
    purchaseTokens: string[],
  ): Promise<IapPurchaseRow[]> {
    if (!purchaseTokens.length) return [];
    return this.model
      .find({
        platform,
        purchaseToken: { $in: purchaseTokens },
        status: IapPurchaseStatus.GRANTED,
      })
      .lean<IapPurchaseRow[]>();
  }

  /** Purchases that went through (granted or later refunded): `is_first` check. */
  async countSettled(userId: string): Promise<number> {
    return this.model.countDocuments({
      userId: new Types.ObjectId(userId),
      status: { $in: [IapPurchaseStatus.GRANTED, IapPurchaseStatus.REFUNDED] },
    });
  }

  /** M18b review flag: this Captain's refunded purchases since `since`. */
  async findRefundedSince(
    userId: string,
    since: Date,
  ): Promise<IapPurchaseRow[]> {
    return this.model
      .find({
        userId: new Types.ObjectId(userId),
        status: IapPurchaseStatus.REFUNDED,
        refundedAt: { $gte: since },
      })
      .sort({ refundedAt: 1 })
      .lean<IapPurchaseRow[]>();
  }

  /** Granted but not acknowledged on the store yet (acknowledge retry). */
  async findUnacknowledged(limit: number): Promise<IapPurchaseRow[]> {
    return this.model
      .find({
        status: IapPurchaseStatus.GRANTED,
        acknowledgedAt: { $exists: false },
      })
      .sort({ createdAt: 1 })
      .limit(limit)
      .lean<IapPurchaseRow[]>();
  }
}
