import { Injectable } from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Achievement,
  AchievementDocument,
} from '../schemas/achievement.schema';
import { CreateAchmDocDto, UpdateAchmDocDto } from '../dto/achievementDoc.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { AchievementTaskKey } from '../types/achievement.type';

@Injectable()
export class AchievementRepository {
  constructor(
    @InjectModel(Achievement.name)
    private achievementModel: Model<AchievementDocument>,
  ) {}

  async create(data: CreateAchmDocDto): Promise<AchievementDocument> {
    const doc = new this.achievementModel(data);
    return doc.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Achievement>> {
    const query = this.achievementModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      throwNotFoundException('Achievement not found', id);
    }

    return findDoc;
  }

  async findByTaskKey(
    taskKey: AchievementTaskKey,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Achievement> | null> {
    const query = this.achievementModel.findOne({ taskKey });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
    projection?: MongoProjection,
  ): Promise<{
    data: MongoEntity<Achievement>[];
    total: number;
  }> {
    const skip = page * limit;

    const query = this.achievementModel
      .find({})
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const [totalAchms, data] = await Promise.all([
      this.achievementModel.countDocuments({}),
      query.lean(),
    ]);

    return {
      data,
      total: totalAchms,
    };
  }

  async search(
    text: string,
    limit: number = 10,
    page: number = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Achievement>[]; total: number }> {
    const skip = page * limit;

    const findQuery: any[] = [];

    if (Types.ObjectId.isValid(text)) {
      findQuery.push(
        { _id: new Types.ObjectId(text) },
        { gameMode: new Types.ObjectId(text) },
        { 'tiers.rewardId': new Types.ObjectId(text) },
      );
    } else {
      const escapedText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      findQuery.push(
        { taskKey: { $regex: escapedText, $options: 'i' } },
        { 'name.en': { $regex: escapedText, $options: 'i' } },
        { 'requiredTask.en': { $regex: escapedText, $options: 'i' } },
      );
    }

    const query = this.achievementModel
      .find({ $or: findQuery })
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const [data, totalAchms] = await Promise.all([
      query.lean(),
      this.achievementModel.countDocuments({ $or: findQuery }),
    ]);

    return {
      data,
      total: totalAchms,
    };
  }

  async update(
    id: string,
    data: UpdateAchmDocDto,
  ): Promise<AchievementDocument> {
    data = removeUndefined(data);

    const updated = await this.achievementModel.findByIdAndUpdate(
      id,
      { $set: data },
      {
        returnDocument: 'after',
      },
    );

    if (!updated) throwNotFoundException('Achievement not found', id);

    return updated;
  }

  async deleteById(id: string): Promise<boolean> {
    const result = await this.achievementModel.deleteOne({ _id: id });
    if (!result.acknowledged || result.deletedCount === 0)
      throwNotFoundException('Achievement not found', id);
    return result.deletedCount === 1;
  }

  async findNamesByRewardId(rewardId: string): Promise<string[]> {
    if (!Types.ObjectId.isValid(rewardId)) return [];

    const achievements = await this.achievementModel
      .find({ 'tiers.rewardId': new Types.ObjectId(rewardId) })
      .select('name.en')
      .lean();

    return achievements
      .map((achievement) => achievement.name?.en)
      .filter((name): name is string => Boolean(name));
  }

  async existsByGameMode(gameModeId: string): Promise<boolean> {
    return !!(await this.achievementModel.exists({
      gameMode: new Types.ObjectId(gameModeId),
    }));
  }
}
