import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  TrainingBest,
  TrainingBestDocument,
} from '../schemas/training-best.schema';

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
}
