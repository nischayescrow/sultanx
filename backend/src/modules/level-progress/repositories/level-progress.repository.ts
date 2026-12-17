import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  LevelProgress,
  LevelProgressDocument,
} from '../schemas/level-progress.schema';
import {
  CreateLevelProgressDto,
  UpdateLevelProgressDto,
} from '../dto/level-progress.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { EXPORT_SECTION_LIMIT } from '@/common/mongo/account-export';

@Injectable()
export class LevelProgressRepository {
  constructor(
    @InjectModel(LevelProgress.name)
    private levelProgressModel: Model<LevelProgressDocument>,
  ) {}

  /** Persists a new document from the DTO payload. */
  async create(data: CreateLevelProgressDto): Promise<LevelProgressDocument> {
    const levelDoc = new this.levelProgressModel(data);
    return await levelDoc.save();
  }

  /** Persists a new document from the DTO payload. */
  async createMany(docs: CreateLevelProgressDto[]): Promise<void> {
    if (!docs.length) return;
    try {
      await this.levelProgressModel.insertMany(docs, { ordered: false });
    } catch (error: any) {
      if (error?.code !== 11000 && error?.name !== 'MongoBulkWriteError') {
        throw error;
      }
    }
  }

  /** Of `levels`, those whose level-up reward this user already got a row for. */
  async paidLevels(userId: string, levels: number[]): Promise<Set<number>> {
    const rows = await this.levelProgressModel
      .find(
        {
          userId,
          currentLevel: { $in: levels },
          rewardGrantId: { $ne: null },
        },
        { currentLevel: 1 },
      )
      .lean<{ currentLevel: number }[]>();
    return new Set(rows.map((r) => r.currentLevel));
  }

  /** Lists progress/history rows for one user. */
  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<LevelProgress>[]> {
    const query = this.levelProgressModel
      .find({ userId })
      .sort({ changedAt: -1 });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  /** Get User Level Popup for API or internal callers. */
  async getUserLevelPopup(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<LevelProgress> | null> {
    const query = this.levelProgressModel
      .findOne({ userId })
      .sort({ changedAt: -1, currentLevel: -1 });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<LevelProgress>> {
    const query = this.levelProgressModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Level progresss do not found!', id);
      throw new NotFoundException('Level progresss do not found!');
    }

    return findDoc;
  }

  /** Applies a partial update and returns the saved document. */
  async update(
    id: string,
    data: UpdateLevelProgressDto,
  ): Promise<LevelProgressDocument> {
    const updated = await this.levelProgressModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating Level progress!',
      );
    }

    return updated;
  }

  /** Removes document(s) and related cache entries. */
  async delete(id: string): Promise<LevelProgressDocument> {
    const deleted = await this.levelProgressModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Level progress!',
      );
    }

    return deleted;
  }

  /** Removes document(s) and related cache entries. */
  async deleteByUserId(userId: string) {
    return await this.levelProgressModel.deleteMany({
      userId,
    });
  }

  /** SET-14 export hook: newest first, one past the cap so a cut shows. */
  findForExport(userId: string): Promise<unknown[]> {
    return this.levelProgressModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ _id: -1 })
      .limit(EXPORT_SECTION_LIMIT + 1)
      .lean<unknown[]>()
      .exec();
  }
}
