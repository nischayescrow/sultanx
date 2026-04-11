import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import {
  DailyReward,
  DailyRewardDocument,
} from '../schemas/daily-reward.schema';
import { CreateDailyRewardDto } from '../dto/create-daily-reward.dto';

@Injectable()
export class DailyRewardRepository {
  constructor(
    @InjectModel(DailyReward.name)
    private dailyRewardModel: Model<DailyRewardDocument>,
  ) {}

  async create(data: CreateDailyRewardDto): Promise<DailyRewardDocument> {
    const reward = new this.dailyRewardModel(data);
    return await reward.save();
  }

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

  async findByDay(day: number): Promise<DailyRewardDocument | null> {
    const findDoc = await this.dailyRewardModel.findOne({
      day,
    });

    return findDoc;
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
