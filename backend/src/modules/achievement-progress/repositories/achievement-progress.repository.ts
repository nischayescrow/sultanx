import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import {
  CreateAchievementProgressDto,
  UpdateAchievementProgressDto,
} from '../dto/achievement-progress.dto';
import {
  AchievementProgress,
  AchievementProgressDocument,
  createEmptyAchievementTasks,
} from '../schemas/achievement-progress.schema';
import { removeUndefined } from '@/utils/helperFunctions';

@Injectable()
export class AchievementProgressRepository {
  constructor(
    @InjectModel(AchievementProgress.name)
    private readonly achievementProgressModel: Model<AchievementProgressDocument>,
  ) {}

  async create(
    data: CreateAchievementProgressDto,
  ): Promise<AchievementProgressDocument> {
    try {
      const doc = new this.achievementProgressModel({
        userId: data.userId,
        tasks: data.tasks ?? createEmptyAchievementTasks(),
      });
      return await doc.save();
    } catch (error: any) {
      if (error?.code === 11000) {
        throw new BadRequestException(
          'Achievement progress already exists for this user.',
        );
      }
      throw error;
    }
  }

  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AchievementProgress> | null> {
    const query = this.achievementProgressModel.findOne({ userId });
    if (projection) query.select(projection);
    return await query.lean();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AchievementProgress>> {
    const query = this.achievementProgressModel.findById(id);
    if (projection) query.select(projection);

    const document = await query.lean();

    if (!document) {
      throwNotFoundException('Achievement progress document not found.', id);
    }

    return document;
  }

  async update(
    id: string,
    data: UpdateAchievementProgressDto,
  ): Promise<AchievementProgressDocument> {
    const updated = await this.achievementProgressModel.findByIdAndUpdate(
      id,
      { $set: removeUndefined(data) },
      { returnDocument: 'after' },
    );

    if (!updated) {
      throwNotFoundException('Achievement progress document not found.', id);
    }
    return updated;
  }

  async delete(id: string): Promise<AchievementProgressDocument> {
    const deleted = await this.achievementProgressModel.findByIdAndDelete(id);
    if (!deleted) {
      throwNotFoundException('Achievement progress document not found.', id);
    }
    return deleted;
  }

  async deleteByUserId(userId: string): Promise<number> {
    const result = await this.achievementProgressModel.deleteMany({ userId });
    return result.deletedCount;
  }
}

// DriftGame-compatible repository name.
export { AchievementProgressRepository as AchmtProgressRepository };
