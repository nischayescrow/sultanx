import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import {
  DailyReward,
  DailyRewardDocument,
  RewardDay,
} from '../schemas/daily-reward.schema';
import { CreateDailyRewardDto } from '../dto/create-daily-reward.dto';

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
}
