import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  IapReviewFlag,
  IapReviewFlagDocument,
  IapReviewFlagStatus,
  IapReviewReason,
} from '../schemas/iap-review-flag.schema';
import { MongoEntity } from '@/types/common.type';

export type IapReviewFlagRow = MongoEntity<IapReviewFlag>;

@Injectable()
export class IapReviewFlagRepository {
  constructor(
    @InjectModel(IapReviewFlag.name)
    private readonly model: Model<IapReviewFlagDocument>,
  ) {}

  /**
   * Flags the Captain (one row per Captain; a later refund refreshes the
   * count and the purchase list). Returns the row before the call (null =
   * new flag).
   */
  async flag(input: {
    userId: string;
    refunds90d: number;
    purchaseIds: string[];
    at: Date;
  }): Promise<IapReviewFlagRow | null> {
    const userId = new Types.ObjectId(input.userId);
    const update = {
      $setOnInsert: {
        userId,
        status: IapReviewFlagStatus.OPEN,
        reason: IapReviewReason.REFUNDS_90D,
        flaggedAt: input.at,
      },
      $set: { refunds90d: input.refunds90d, lastRefundAt: input.at },
      $addToSet: {
        purchaseIds: {
          $each: input.purchaseIds.map((id) => new Types.ObjectId(id)),
        },
      },
    };
    try {
      return await this.model
        .findOneAndUpdate({ userId }, update, {
          upsert: true,
          returnDocument: 'before',
        })
        .lean<IapReviewFlagRow>();
    } catch (error) {
      // Two refunds at once: the other upsert created the row; update it.
      if ((error as { code?: number })?.code !== 11000) throw error;
      return this.model
        .findOneAndUpdate({ userId }, update, { returnDocument: 'before' })
        .lean<IapReviewFlagRow>();
    }
  }

  async findByUser(userId: string): Promise<IapReviewFlagRow | null> {
    return this.model
      .findOne({ userId: new Types.ObjectId(userId) })
      .lean<IapReviewFlagRow>();
  }

  /** Support / admin queue: newest refund first. */
  async list(
    status: IapReviewFlagStatus,
    limit: number,
    page: number,
  ): Promise<{ rows: IapReviewFlagRow[]; total: number }> {
    const [rows, total] = await Promise.all([
      this.model
        .find({ status })
        .sort({ lastRefundAt: -1 })
        .skip(page * limit)
        .limit(limit)
        .lean<IapReviewFlagRow[]>(),
      this.model.countDocuments({ status }),
    ]);
    return { rows, total };
  }
}
