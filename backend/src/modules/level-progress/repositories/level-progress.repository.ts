import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  LevelProgress,
  LevelProgressDocument,
} from '../schemas/level-progress.schema';
import {
  CreateLevelProgressDto,
  UpdateLevelProgressDto,
} from '../dto/level-progress.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class LevelProgressRepository {
  constructor(
    @InjectModel(LevelProgress.name)
    private levelProgressModel: Model<LevelProgressDocument>,
  ) {}

  async create(data: CreateLevelProgressDto): Promise<LevelProgressDocument> {
    const levelDoc = new this.levelProgressModel(data);
    return await levelDoc.save();
  }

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

  async getUserLevelPopup(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<LevelProgress> | null> {
    const query = this.levelProgressModel
      .findOne({ userId })
      .sort({ changedAt: -1 });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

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

  async delete(id: string): Promise<LevelProgressDocument> {
    const deleted = await this.levelProgressModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Level progress!',
      );
    }

    return deleted;
  }

  async deleteByUserId(userId: string) {
    return await this.levelProgressModel.deleteMany({
      userId,
    });
  }
}
