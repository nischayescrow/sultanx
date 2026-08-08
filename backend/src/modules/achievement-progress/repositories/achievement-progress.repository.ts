import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, UpdateQuery } from 'mongoose';
import {
  AchievementProgress,
  AchmtProgressDoc,
  createEmptyAchievementTasks,
} from '../schemas/achievement-progress.schema';
import {
  CreateAchmtProgressDto,
  UpdateAchmtProgressDto,
} from '../dto/achievement-progress.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class AchmtProgressRepository {
  constructor(
    @InjectModel(AchievementProgress.name)
    private achievementProgressModel: Model<AchmtProgressDoc>,
  ) {}

  async create(data: CreateAchmtProgressDto): Promise<AchmtProgressDoc> {
    const doc = new this.achievementProgressModel({
      userId: data.userId,
      tasks: data.tasks ?? createEmptyAchievementTasks(),
    });
    return await doc.save();
  }

  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AchievementProgress> | null> {
    const query = this.achievementProgressModel.findOne({ userId });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AchievementProgress>> {
    const query = this.achievementProgressModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Achievement progress document do not found!', id);
      throw new NotFoundException(
        'Achievement progress document do not found!',
      );
    }

    return findDoc;
  }

  async update(
    id: string,
    data: UpdateAchmtProgressDto | UpdateQuery<AchmtProgressDoc>,
  ): Promise<AchmtProgressDoc> {
    const updated = await this.achievementProgressModel.findByIdAndUpdate(
      id,
      data,
      {
        returnDocument: 'after',
      },
    );

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating Achievement progress!',
      );
    }

    return updated;
  }

  /**
   * Atomic progress update. Returns the document BEFORE the update
   * so callers can diff unlocked tiers.
   */
  async findOneAndUpdateByUserId(
    userId: string,
    update: UpdateQuery<AchmtProgressDoc>,
  ): Promise<MongoEntity<AchievementProgress> | null> {
    return await this.achievementProgressModel
      .findOneAndUpdate({ userId }, update, {
        returnDocument: 'before',
        lean: true,
        upsert: false,
      })
      .exec();
  }

  async delete(id: string): Promise<AchmtProgressDoc> {
    const deleted = await this.achievementProgressModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Achievement progress!',
      );
    }

    return deleted;
  }

  async deleteByUserId(userId: string) {
    await this.achievementProgressModel.deleteMany({ userId });
  }

  async findAllUserIds(): Promise<string[]> {
    const docs = await this.achievementProgressModel
      .find({}, { userId: 1 })
      .lean();
    return docs.map((d) => String(d.userId));
  }
}
