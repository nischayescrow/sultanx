import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import {
  RewardProgress,
  RewardProgressDocument,
} from '../schemas/reward-progress.schema';
import { RewardProgressPayload } from '../types/daily-reward.type';

@Injectable()
export class RewardProgressRepository {
  constructor(
    @InjectModel(RewardProgress.name)
    private readonly rewardProgressModel: Model<RewardProgressDocument>,
  ) {}

  async create(data: RewardProgressPayload): Promise<RewardProgressDocument> {
    return new this.rewardProgressModel(data).save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RewardProgress>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid reward progress id!');
    }

    const query = this.rewardProgressModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    const rewardProgress = await query.lean();

    if (!rewardProgress) {
      throw new NotFoundException('Reward progress not found!');
    }

    return rewardProgress;
  }

  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RewardProgress>> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const query = this.rewardProgressModel.findOne({ userId });

    if (projection) {
      query.select(projection);
    }

    const rewardProgress = await query.lean();

    if (!rewardProgress) {
      throw new NotFoundException('Reward progress not found!');
    }

    return rewardProgress;
  }

  async update(
    id: string,
    data: Partial<RewardProgressPayload>,
  ): Promise<MongoEntity<RewardProgress>> {
    const rewardProgress = await this.rewardProgressModel
      .findByIdAndUpdate(id, { $set: removeUndefined(data) }, {
        returnDocument: 'after',
      })
      .lean();

    if (!rewardProgress) {
      throw new NotFoundException('Reward progress not found!');
    }

    return rewardProgress;
  }

  async deleteById(id: string): Promise<MongoEntity<RewardProgress>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid reward progress id!');
    }

    const rewardProgress = await this.rewardProgressModel
      .findByIdAndDelete(id)
      .lean();

    if (!rewardProgress) {
      throw new NotFoundException('Reward progress not found!');
    }

    return rewardProgress;
  }
}
