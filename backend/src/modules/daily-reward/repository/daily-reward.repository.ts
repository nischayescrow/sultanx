import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import {
  DailyReward,
  DailyRewardDocument,
} from '../schemas/daily-reward.schema';
import {
  CreateDailyRewardDto,
  UpdateDailyRewardDto,
} from '../dto/create-daily-reward.dto';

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
  ): Promise<{ data: DailyRewardDocument[]; total: number }> {
    const skip = page * limit;
    const totalDocs = await this.dailyRewardModel.countDocuments({});

    return {
      data: await this.dailyRewardModel.find({}).limit(limit).skip(skip),
      total: totalDocs,
    };
  }

  async search(
    text: string,
    limit: number = 10,
    page: number = 0,
  ): Promise<{ data: DailyRewardDocument[]; total: number }> {
    const findQuery = {
      $or: [{ reward_type: { $regex: text, $options: 'i' } }],
    };

    const skip = page * limit;
    const totalRewards = await this.dailyRewardModel.countDocuments(findQuery);

    return {
      data: await this.dailyRewardModel.find(findQuery).limit(limit).skip(skip),
      total: totalRewards,
    };
  }

  async update(
    id: string,
    data: UpdateDailyRewardDto,
  ): Promise<DailyRewardDocument | null> {
    const findDoc = await this.findById(id);

    if (!findDoc) {
      return null;
    }

    const updatedDailyReward = await this.dailyRewardModel.findByIdAndUpdate(
      id,
      { $set: data },
      { returnDocument: 'after' },
    );

    // console.log('updatedDailyReward: ', updatedDailyReward);

    return updatedDailyReward;
  }

  async delete(id: string): Promise<DailyRewardDocument | null> {
    return await this.dailyRewardModel.findByIdAndDelete(id);
  }
}
