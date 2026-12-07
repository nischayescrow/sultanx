import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Achievement,
  AchievementDocument,
} from '../schemas/achievement.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { AchievementTaskKey } from '../types/achievement.type';

@Injectable()
export class AchievementRepository {
  constructor(
    @InjectModel(Achievement.name)
    private achievementModel: Model<AchievementDocument>,
  ) {}

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Achievement>> {
    const query = this.achievementModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Achievement do not found!', id);
      throw new NotFoundException('Achievement do not found!');
    }

    return findDoc;
  }

  /** Queries records by By Task Key. */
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

  /** Paginated or full list with optional Redis cache. */
  async findAll(
    projection?: MongoProjection,
  ): Promise<MongoEntity<Achievement>[]> {
    const query = this.achievementModel.find({});

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Upsert By Task Key. */
  async upsertByTaskKey(
    taskKey: AchievementTaskKey,
    data: Partial<Achievement>,
  ): Promise<MongoEntity<Achievement>> {
    const updated = await this.achievementModel
      .findOneAndUpdate(
        { taskKey },
        { $set: data },
        { upsert: true, returnDocument: 'after', lean: true },
      )
      .exec();

    return updated as MongoEntity<Achievement>;
  }

  /** Removes document(s) and related cache entries. */
  async deleteAll(): Promise<void> {
    await this.achievementModel.deleteMany({});
  }

  /** Replaces entire collection contents (seed/migration). */
  async replaceAll(
    docs: Array<Partial<Achievement> & { taskKey: AchievementTaskKey }>,
  ): Promise<MongoEntity<Achievement>[]> {
    await this.deleteAll();
    if (!docs.length) return [];
    const inserted = await this.achievementModel.insertMany(docs, {
      ordered: true,
    });
    return inserted.map((d) => d.toObject());
  }
}
