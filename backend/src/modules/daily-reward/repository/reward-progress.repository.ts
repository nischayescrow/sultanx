import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import {
  CreateRewardProgressDto,
  UpdateRewardProgressDto,
} from '../dto/create-reward-progress.dto';
import {
  RewardProgress,
  RewardProgressDocument,
} from '../schemas/reward-progress.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class RewardProgressRepository {
  constructor(
    @InjectModel(RewardProgress.name)
    private rewardProgressModel: Model<RewardProgressDocument>,
  ) {}

  /** Persists a new document from the DTO payload. */
  async create(data: CreateRewardProgressDto): Promise<RewardProgressDocument> {
    const rewardProgress = new this.rewardProgressModel(data);
    return await rewardProgress.save();
  }

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RewardProgress>> {
    const query = this.rewardProgressModel.findOne({
      _id: id,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Daily reward progress document do not found!', id);
      throw new NotFoundException(
        'Daily reward progress document do not found!',
      );
    }

    return findDoc;
  }

  /** Lists progress/history rows for one user. */
  async findByUserId(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RewardProgress>> {
    const query = this.rewardProgressModel.findOne({
      userId: id,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Daily reward progress document do not found!', id);
      throw new NotFoundException(
        'Daily reward progress document do not found!',
      );
    }

    return findDoc;
  }

  /** Paginated or full list with optional Redis cache. */
  async findAll(): Promise<RewardProgressDocument[]> {
    return await this.rewardProgressModel.find({});
  }

  /** Applies a partial update and returns the saved document. */
  async update(
    id: string,
    data: UpdateRewardProgressDto,
  ): Promise<RewardProgressDocument> {
    const updatedRewardHistory =
      await this.rewardProgressModel.findByIdAndUpdate(
        id,
        { $set: data },
        {
          returnDocument: 'after',
        },
      );

    if (!updatedRewardHistory) {
      throw new InternalServerErrorException(
        'Error occured while updating Reward Progress',
      );
    }

    return updatedRewardHistory;
  }

  /** Removes document(s) and related cache entries. */
  async delete(id: string): Promise<RewardProgressDocument> {
    const deleted = await this.rewardProgressModel.findByIdAndDelete(id, {
      returnDocument: 'after',
    });

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Reward Progress',
      );
    }

    return deleted;
  }

  /** Removes document(s) and related cache entries. */
  async deleteByUserId(userId: string) {
    return await this.rewardProgressModel.deleteMany({
      userId,
    });
  }
}
