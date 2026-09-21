import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import {
  DailyReward,
  DailyRewardDocument,
  RewardDay,
} from '../schemas/daily-reward.schema';
import { CreateDailyRewardPayloadDto } from '../types/daily-reward.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class DailyRewardRepository {
  constructor(
    @InjectModel(DailyReward.name)
    private dailyRewardModel: Model<DailyRewardDocument>,
  ) {}
  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<DailyReward>> {
    const query = this.dailyRewardModel.findOne({
      _id: id,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Daily reward do not found!', id);
      throw new NotFoundException('Daily reward do not found!');
    }

    return findDoc;
  }

  /** Get Active One for API or internal callers. */
  async getActiveOne(
    projection?: MongoProjection,
  ): Promise<DailyRewardDocument> {
    const query = this.dailyRewardModel.findOne({
      isActive: true,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Daily reward active cycle do not found!');
      throw new NotFoundException('Daily reward active cycle do not found!');
    }

    return findDoc;
  }

  /** Queries records by By Day. */
  async findByDay(
    cycle_id: string,
    day: number,
    projection?: MongoProjection,
  ): Promise<RewardDay | null> {
    const findDoc = await this.findById(cycle_id);

    if (!findDoc) {
      return null;
    }

    const doc = findDoc.rewards[day - 1];

    return doc;
  }

  /** Paginated or full list with optional Redis cache. */
  async findAll(projection?: MongoProjection): Promise<DailyRewardDocument[]> {
    try {
      const query = this.dailyRewardModel.find({});

      if (projection) {
        query.select(projection);
      }

      const findDocs = await query.lean();

      if (!findDocs) {
        console.log('Daily reward do not found!');
        throw new NotFoundException('Daily reward do not found!');
      }

      return findDocs;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Applies a partial update and returns the saved document. */
  async update(
    id: string,
    data: Partial<CreateDailyRewardPayloadDto>,
  ): Promise<DailyRewardDocument | null> {
    const findDoc = await this.findById(id);

    if (!findDoc) {
      return null;
    }

    data = removeUndefined(data);

    const updatedDailyReward = await this.dailyRewardModel.findByIdAndUpdate(
      id,
      { $set: data },
      { returnDocument: 'after' },
    );

    // console.log('updatedDailyReward: ', updatedDailyReward);

    return updatedDailyReward;
  }

  /** Deactive Others. */
  async deactiveOthers(id: string) {
    try {
      await this.dailyRewardModel.updateMany(
        { _id: { $ne: new Types.ObjectId(id) } },
        { isActive: false },
      );
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
