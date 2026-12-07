import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { MongoEntity } from '@/types/common.type';
import { LxpBoost, LxpBoostDocument } from '../schemas/lxp-boost.schema';
import type { LxpBoostSource } from '../types/lxp-boost.types';
import { EXPORT_SECTION_LIMIT } from '@/common/mongo/account-export';

@Injectable()
export class LxpBoostRepository {
  constructor(
    @InjectModel(LxpBoost.name)
    private readonly model: Model<LxpBoostDocument>,
  ) {}

  /** Inserts once per `sourceRef`; a repeat returns the stored boost unchanged. */
  async insertOnce(data: {
    userId: string;
    source: LxpBoostSource;
    sourceRef: string;
    multiplier: number;
    startsAt: Date;
    endsAt: Date;
  }): Promise<MongoEntity<LxpBoost>> {
    try {
      const row = await this.model.findOneAndUpdate(
        { sourceRef: data.sourceRef },
        {
          $setOnInsert: {
            userId: new Types.ObjectId(data.userId),
            source: data.source,
            sourceRef: data.sourceRef,
            multiplier: data.multiplier,
            startsAt: data.startsAt,
            endsAt: data.endsAt,
          },
        },
        { upsert: true, returnDocument: 'after' },
      );
      return row.toObject();
    } catch (error) {
      // Two parallel upserts on a unique key: the loser reads the winner's row.
      if ((error as { code?: number })?.code === 11000) {
        const row = await this.model
          .findOne({ sourceRef: data.sourceRef })
          .lean<MongoEntity<LxpBoost>>();
        if (row) return row;
      }
      throw error;
    }
  }

  /** The user's boosts running at `at`, highest multiplier first. */
  async findActive(userId: string, at: Date): Promise<MongoEntity<LxpBoost>[]> {
    return this.model
      .find({
        userId: new Types.ObjectId(userId),
        startsAt: { $lte: at },
        endsAt: { $gt: at },
      })
      .sort({ multiplier: -1, endsAt: -1 })
      .lean<MongoEntity<LxpBoost>[]>();
  }

  async findBySourceRef(
    sourceRef: string,
  ): Promise<MongoEntity<LxpBoost> | null> {
    return this.model.findOne({ sourceRef }).lean<MongoEntity<LxpBoost>>();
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
