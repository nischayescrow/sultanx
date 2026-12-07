import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  AchievementProgressTrxn,
  AchievementProgressTrxnDocument,
} from '../schemas/achievement-progress-trxn.schema';
import { CreateAchievementProgressTrxn } from '../types/achievement-progress-trxn.type';

@Injectable()
export class AchievementProgressTrxnRepository {
  private readonly logger = new Logger(AchievementProgressTrxnRepository.name);

  constructor(
    @InjectModel(AchievementProgressTrxn.name)
    private readonly model: Model<AchievementProgressTrxnDocument>,
  ) {}

  /** Insert unlock rows. Duplicate user+task+tier (retry) is ignored. */
  async createMany(rows: CreateAchievementProgressTrxn[]): Promise<void> {
    if (!rows.length) return;

    const docs = rows.map((row) => ({
      userId: new Types.ObjectId(row.userId),
      taskKey: row.taskKey,
      tier: row.tier,
      requiredAmount: row.requiredAmount,
      progressValue: row.progressValue,
      rewardId: new Types.ObjectId(row.rewardId),
      gameDataTrnxId: row.gameDataTrnxId
        ? new Types.ObjectId(row.gameDataTrnxId)
        : null,
      matchId: row.matchId ? new Types.ObjectId(row.matchId) : null,
      unlockedAt: row.unlockedAt,
      acked: row.acked ?? false,
    }));

    try {
      await this.model.insertMany(docs, { ordered: false });
    } catch (error: unknown) {
      const code = (error as { code?: number })?.code;
      const name = (error as { name?: string })?.name;
      if (code === 11000 || name === 'MongoBulkWriteError') {
        this.logger.warn(
          `Achievement progress trxn duplicate ignored count=${rows.length}`,
        );
        return;
      }
      throw error;
    }
  }

  /** Account purge hook. */
  async deleteByUserId(userId: string): Promise<number> {
    const res = await this.model.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return res.deletedCount;
  }
}
