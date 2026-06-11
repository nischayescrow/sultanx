import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import {
  DailyReward,
  DailyRewardDocument,
  RewardDay,
} from '../schemas/daily-reward.schema';
import { CreateDailyRewardPayloadDto } from '../types/daily-reward.type';
import { removeUndefined } from '@/utils/helperFunctions';

@Injectable()
export class DailyRewardRepository {
  constructor(
    @InjectModel(DailyReward.name)
    private dailyRewardModel: Model<DailyRewardDocument>,
  ) {}
  async findById(id: string): Promise<DailyRewardDocument | null> {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid reward cycle id!');
    }

    const findDoc = await this.dailyRewardModel.findOne({
      _id: id,
    });

    return findDoc;
  }

  async getActiveOne(): Promise<DailyRewardDocument | null> {
    const findDoc = await this.dailyRewardModel.findOne({
      isActive: true,
    });

    return findDoc;
  }

  async findByDay(cycle_id: string, day: number): Promise<RewardDay | null> {
    const findDoc = await this.findById(cycle_id);

    if (!findDoc) {
      return null;
    }

    const doc = findDoc.rewards[day - 1];

    return doc;
  }

  async findByDisplayName(name: string): Promise<DailyRewardDocument | null> {
    const findDoc = await this.dailyRewardModel.findOne({ displayName: name });

    if (!findDoc) {
      return null;
    }

    return findDoc;
  }

  async findAll(): Promise<DailyRewardDocument[]> {
    try {
      const findDocs = await this.dailyRewardModel.find({});

      return findDocs;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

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
