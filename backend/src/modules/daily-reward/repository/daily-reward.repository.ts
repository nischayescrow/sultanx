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
      throw new BadRequestException('Invalid user id!');
    }

    const findDoc = await this.dailyRewardModel.findOne({
      _id: id,
    });

    return findDoc;
  }

  async findByVersion(version: string): Promise<DailyRewardDocument | null> {
    const findDoc = await this.dailyRewardModel.findOne({
      version,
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

    const [doc] = findDoc.rewards.filter((d) => d.day === day);

    return doc;
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
    all: boolean = false,
  ): Promise<{ data: DailyRewardDocument[]; total: number }> {
    const skip = page * limit;
    const totalDocs = await this.dailyRewardModel.countDocuments({});

    const data = all
      ? await this.dailyRewardModel.find({})
      : await this.dailyRewardModel.find({}).limit(limit).skip(skip);

    return {
      data,
      total: totalDocs,
    };
  }
}
