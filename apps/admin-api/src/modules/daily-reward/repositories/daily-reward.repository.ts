import { BadRequestException, Injectable } from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined, toDotNotation } from '@/utils/helperFunctions';
import {
  DailyReward,
  DailyRewardDocument,
} from '../schemas/daily-reward.schema';
import { DailyRewardPayload } from '../types/daily-reward.type';

interface DailyRewardListResult {
  data: MongoEntity<DailyReward>[];
  total: number;
}

@Injectable()
export class DailyRewardRepository {
  constructor(
    @InjectModel(DailyReward.name)
    private readonly dailyRewardModel: Model<DailyRewardDocument>,
  ) {}

  async create(data: DailyRewardPayload): Promise<DailyRewardDocument> {
    return new this.dailyRewardModel(data).save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<DailyReward>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid daily reward id!');
    }

    const query = this.dailyRewardModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    const dailyReward = await query.lean();

    if (!dailyReward) {
      throwNotFoundException('Daily reward not found!', id);
    }

    return dailyReward;
  }

  async getActiveOne(
    projection?: MongoProjection,
  ): Promise<MongoEntity<DailyReward>> {
    const query = this.dailyRewardModel.findOne({ isActive: true });

    if (projection) {
      query.select(projection);
    }

    const dailyReward = await query.lean();

    if (!dailyReward) {
      throwNotFoundException(
        'Daily reward active cycle not found!',
        'active-cycle',
      );
    }

    return dailyReward;
  }

  async findByDisplayName(
    displayName: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<DailyReward> | null> {
    const query = this.dailyRewardModel.findOne({
      displayName: this.exactRegex(displayName),
    });

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
    projection?: MongoProjection,
  ): Promise<DailyRewardListResult> {
    const query = this.dailyRewardModel
      .find({})
      .sort({ createdAt: -1, _id: -1 });

    if (!all) {
      query.limit(limit).skip(page * limit);
    }

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.dailyRewardModel.countDocuments({}),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<DailyRewardListResult> {
    const escapedText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const searchQuery = isValidObjectId(text)
      ? { _id: new Types.ObjectId(text) }
      : { displayName: { $regex: escapedText, $options: 'i' } };

    const query = this.dailyRewardModel
      .find(searchQuery)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .skip(page * limit);

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.dailyRewardModel.countDocuments(searchQuery),
    ]);

    return { data, total };
  }

  async update(
    id: string,
    data: Partial<DailyRewardPayload>,
  ): Promise<MongoEntity<DailyReward>> {
    await this.findById(id);

    const dailyReward = await this.dailyRewardModel
      .findByIdAndUpdate(
        id,
        { $set: toDotNotation(data) },
        {
          returnDocument: 'after',
        },
      )
      .lean();

    if (!dailyReward) {
      throwNotFoundException('Daily reward not found!', id);
    }

    return dailyReward;
  }

  async deactiveOthers(id: string): Promise<void> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid daily reward id!');
    }

    await this.dailyRewardModel.updateMany(
      { _id: { $ne: new Types.ObjectId(id) } },
      { isActive: false },
    );
  }

  async findDisplayNamesByGameDataId(gameDataId: string): Promise<string[]> {
    if (!isValidObjectId(gameDataId)) return [];

    const objectId = new Types.ObjectId(gameDataId);
    const dailyRewards = await this.dailyRewardModel
      .find({
        $or: [
          { 'rewards.rewardIds': objectId },
          { 'rewards.bumperReward.bumperRewardIds': objectId },
        ],
      })
      .select('displayName')
      .lean();

    return dailyRewards
      .map((dailyReward) => dailyReward.displayName)
      .filter((displayName): displayName is string => Boolean(displayName));
  }

  async deleteById(id: string): Promise<MongoEntity<DailyReward>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid daily reward id!');
    }

    const dailyReward = await this.dailyRewardModel
      .findByIdAndDelete(id)
      .lean();

    if (!dailyReward) {
      throwNotFoundException('Daily reward not found!', id);
    }

    return dailyReward;
  }

  private exactRegex(value: string): RegExp {
    const escapedValue = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`^${escapedValue}$`, 'i');
  }
}
