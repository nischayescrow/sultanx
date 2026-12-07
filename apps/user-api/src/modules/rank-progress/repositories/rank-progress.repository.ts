import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  RankProgress,
  RankProgressDocument,
} from '../schemas/rank-progress.schema';
import {
  CreateRankProgressDto,
  UpdateRankProgressDto,
} from '../dto/create-rank-progress.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class RankProgressRepository {
  constructor(
    @InjectModel(RankProgress.name)
    private rankProgressModel: Model<RankProgressDocument>,
  ) {}

  /** Persists a new document from the DTO payload. */
  async create(data: CreateRankProgressDto): Promise<RankProgressDocument> {
    const user = new this.rankProgressModel(data);
    return await user.save();
  }

  /** Persists a new document from the DTO payload. */
  async createMany(docs: CreateRankProgressDto[]): Promise<void> {
    if (!docs.length) return;
    try {
      await this.rankProgressModel.insertMany(docs, { ordered: false });
    } catch (error: any) {
      if (error?.code !== 11000 && error?.name !== 'MongoBulkWriteError') {
        throw error;
      }
    }
  }

  /** Lists progress/history rows for one user. */
  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RankProgress>[]> {
    const query = this.rankProgressModel.find({ userId });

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
  ): Promise<MongoEntity<RankProgress>> {
    const query = this.rankProgressModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Rank do not found!', id);
      throw new NotFoundException('Rank do not found!');
    }

    return findDoc;
  }

  /** Applies a partial update and returns the saved document. */
  async update(
    id: string,
    data: UpdateRankProgressDto,
  ): Promise<RankProgressDocument> {
    const updated = await this.rankProgressModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating Rank progress!',
      );
    }

    return updated;
  }

  /** Removes document(s) and related cache entries. */
  async delete(id: string): Promise<RankProgressDocument> {
    const deleted = await this.rankProgressModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Rank progress!',
      );
    }

    return deleted;
  }

  /** Removes document(s) and related cache entries. */
  async deleteByUserId(userId: string) {
    return await this.rankProgressModel.deleteMany({
      userId,
    });
  }
}
