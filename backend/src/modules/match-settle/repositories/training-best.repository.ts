import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  TrainingBest,
  TrainingBestDocument,
} from '../schemas/training-best.schema';
import { EXPORT_SECTION_LIMIT } from '@/common/mongo/account-export';

@Injectable()
export class TrainingBestRepository {
  constructor(
    @InjectModel(TrainingBest.name)
    private readonly model: Model<TrainingBestDocument>,
  ) {}

  async get(userId: string): Promise<number> {
    const row = await this.model
      .findOne({ userId: new Types.ObjectId(userId) }, { bestSingleDrift: 1 })
      .lean<{ bestSingleDrift: number }>();
    return row?.bestSingleDrift ?? 0;
  }

  /** Raises the stored best; returns the best before this call. */
  async raise(
    userId: string,
    points: number,
    matchId: Types.ObjectId,
  ): Promise<number> {
    const uid = new Types.ObjectId(userId);
    const before = await this.model
      .findOneAndUpdate(
        { userId: uid },
        { $setOnInsert: { userId: uid, bestSingleDrift: 0, matchId: null } },
        { upsert: true, returnDocument: 'before' },
      )
      .lean<{ bestSingleDrift: number }>();
    const prev = before?.bestSingleDrift ?? 0;
    if (points > prev) {
      await this.model.updateOne(
        { userId: uid, bestSingleDrift: { $lt: points } },
        { $set: { bestSingleDrift: points, matchId } },
      );
    }
    return prev;
  }

  /**
   * BF69: the best came from a voided match, so it becomes the best of the
   * Captain's other sessions. A best from another match stays.
   */
  async replace(
    userId: string,
    voidedMatchId: Types.ObjectId,
    next: { points: number; matchId: Types.ObjectId } | null,
  ): Promise<void> {
    await this.model.updateOne(
      { userId: new Types.ObjectId(userId), matchId: voidedMatchId },
      {
        $set: {
          bestSingleDrift: next?.points ?? 0,
          matchId: next?.matchId ?? null,
        },
      },
    );
  }

  /** Account purge hook. */
  async deleteByUserId(userId: string): Promise<number> {
    const res = await this.model.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return res.deletedCount;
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
