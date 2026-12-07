import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { MongoEntity } from '@/types/common.type';
import {
  DailyClaim,
  DailyClaimDocument,
  DailyClaimItemStatus,
  DailyClaimRentalStatus,
  DailyClaimStatus,
} from '../schemas/daily-claim.schema';
import { EXPORT_SECTION_LIMIT } from '@/common/mongo/account-export';

type ClaimRow = MongoEntity<DailyClaim>;

export type DailyClaimInsert = Omit<
  DailyClaim,
  'userId' | 'status' | 'createdAt' | 'updatedAt'
> & { userId: string };

export type DailyClaimResults = Pick<
  DailyClaim,
  'rc' | 'lxpBoost' | 'item' | 'rental'
>;

@Injectable()
export class DailyClaimRepository {
  constructor(
    @InjectModel(DailyClaim.name)
    private readonly model: Model<DailyClaimDocument>,
  ) {}

  /**
   * Writes the pending claim for (user, day). The unique index makes the
   * first writer win; others get `inserted: false` and the winner's row.
   */
  async insertPending(
    data: DailyClaimInsert,
  ): Promise<{ row: ClaimRow; inserted: boolean }> {
    try {
      const doc = await this.model.create({
        ...data,
        userId: new Types.ObjectId(data.userId),
        status: DailyClaimStatus.PENDING,
      });
      return { row: doc.toObject(), inserted: true };
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) {
        const row = await this.findByUserDay(data.userId, data.dayKey);
        if (row) return { row, inserted: false };
        // The Day 7 exclusive was granted on another claim (unique grant key).
        if (data.item?.grantKey) {
          const item = { ...data.item };
          delete item.grantKey;
          return this.insertPending({
            ...data,
            item: { ...item, status: DailyClaimItemStatus.ALREADY_OWNED },
          });
        }
      }
      throw error;
    }
  }

  async findByUserDay(
    userId: string,
    dayKey: string,
  ): Promise<ClaimRow | null> {
    return this.model
      .findOne({ userId: new Types.ObjectId(userId), dayKey })
      .lean<ClaimRow>();
  }

  async findById(id: Types.ObjectId | string): Promise<ClaimRow | null> {
    return this.model.findById(id).lean<ClaimRow>();
  }

  /** Claims with `fromKey ≤ dayKey ≤ toKey` (day keys sort as text). */
  async findInRange(
    userId: string,
    fromKey: string,
    toKey: string,
  ): Promise<ClaimRow[]> {
    return this.model
      .find({
        userId: new Types.ObjectId(userId),
        dayKey: { $gte: fromKey, $lte: toKey },
      })
      .lean<ClaimRow[]>();
  }

  async existsForUser(userId: string): Promise<boolean> {
    const row = await this.model.exists({
      userId: new Types.ObjectId(userId),
    });
    return row !== null;
  }

  /** True when an earlier completed claim earned the item `itemId`. */
  async hasEarnedItem(userId: string, itemId: string): Promise<boolean> {
    const row = await this.model.exists({
      userId: new Types.ObjectId(userId),
      status: DailyClaimStatus.COMPLETE,
      'item.itemId': itemId,
      'item.status': {
        $in: [
          DailyClaimItemStatus.GRANTED,
          DailyClaimItemStatus.PENDING_CATALOG,
        ],
      },
    });
    return row !== null;
  }

  /** Pending → complete with the grant results. Null if another request completed it first. */
  async complete(
    id: Types.ObjectId,
    results: DailyClaimResults,
  ): Promise<ClaimRow | null> {
    return this.model
      .findOneAndUpdate(
        { _id: id, status: DailyClaimStatus.PENDING },
        { $set: { ...results, status: DailyClaimStatus.COMPLETE } },
        { returnDocument: 'after' },
      )
      .lean<ClaimRow>();
  }

  /**
   * M17 backfill: completed Day 5 claims recorded before the rental system
   * (`pending_rental_system`) whose rental can still start (useBy ahead).
   */
  async findPendingRentals(now: Date, limit: number): Promise<ClaimRow[]> {
    return this.model
      .find({
        'rental.status': DailyClaimRentalStatus.PENDING_RENTAL_SYSTEM,
        'rental.useBy': { $gt: now },
      })
      .sort({ _id: 1 })
      .limit(limit)
      .lean<ClaimRow[]>();
  }

  async setRentalGranted(id: Types.ObjectId, rentalId: string): Promise<void> {
    await this.model.updateOne(
      {
        _id: id,
        'rental.status': DailyClaimRentalStatus.PENDING_RENTAL_SYSTEM,
      },
      {
        $set: {
          'rental.status': DailyClaimRentalStatus.GRANTED,
          'rental.rentalId': rentalId,
        },
      },
    );
  }

  async deleteByUserId(userId: string): Promise<number> {
    const res = await this.model.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return res.deletedCount ?? 0;
  }

  /** SET-14 export hook: newest first, one past the cap so a cut shows. */
  findForExport(userId: string): Promise<unknown[]> {
    return this.model
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ _id: -1 })
      .limit(EXPORT_SECTION_LIMIT + 1)
      .lean<unknown[]>()
      .exec();
  }
}
