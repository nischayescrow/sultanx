import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import {
  CreateAchievementProgressDto,
  UpdateAchievementProgressDto,
} from '../dto/achievement-progress.dto';
import {
  AchievementProgress,
  AchievementProgressDocument,
} from '../schemas/achievement-progress.schema';
import { removeUndefined } from '@/utils/helperFunctions';

export interface AchievementProgressSeed {
  userId: string | Types.ObjectId;
  achievementId: string | Types.ObjectId;
}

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
      return await this.achievementProgressModel.create(data);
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
  ): Promise<MongoEntity<AchievementProgress>[]> {
    const query = this.achievementProgressModel.find({ userId });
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

  async findByAchievementId(
    achievementId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AchievementProgress>[]> {
    const query = this.achievementProgressModel.find({ achievementId });
    if (projection) query.select(projection);
    return await query.lean();
  }

  async findByUserAndAchievement(
    userId: string,
    achievementId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AchievementProgress> | null> {
    const query = this.achievementProgressModel.findOne({
      userId,
      achievementId,
    });
    if (projection) query.select(projection);
    return await query.lean();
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

  async seedBatch(
    records: AchievementProgressSeed[],
    batchSize = 1000,
  ): Promise<number> {
    if (!Number.isInteger(batchSize) || batchSize < 1) {
      throw new InternalServerErrorException(
        'Seed batch size must be positive.',
      );
    }

    let upserted = 0;

    for (let offset = 0; offset < records.length; offset += batchSize) {
      const batch = records.slice(offset, offset + batchSize);
      const result = await this.achievementProgressModel.bulkWrite(
        batch.map(({ userId, achievementId }) => {
          const normalizedUserId = new Types.ObjectId(userId);
          const normalizedAchievementId = new Types.ObjectId(achievementId);

          return {
            updateOne: {
              filter: {
                userId: normalizedUserId,
                achievementId: normalizedAchievementId,
              },
              update: {
                $setOnInsert: {
                  userId: normalizedUserId,
                  achievementId: normalizedAchievementId,
                  progress: 0,
                  completedAt: null,
                },
              },
              upsert: true,
            },
          };
        }),
        { ordered: false },
      );
      upserted += result.upsertedCount;
    }
    return upserted;
  }
}

// DriftGame-compatible repository name.
export { AchievementProgressRepository as AchmtProgressRepository };
