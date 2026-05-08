import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { RewardItem, RewardItemDocument } from '../schemas/reward-item.schema';
import {
  CreateRewardItemDto,
  UpdateRewardItemDto,
} from '../dto/reward-item.dto';

@Injectable()
export class RewardItemRepository {
  constructor(
    @InjectModel(RewardItem.name)
    private rewardItemModel: Model<RewardItemDocument>,
  ) {}

  async findById(id: string): Promise<RewardItemDocument> {
    const findDoc = await this.rewardItemModel.findOne({ _id: id });

    if (!findDoc) {
      throw new BadRequestException('Reward Item do not found!');
    }

    return findDoc;
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
  ): Promise<{
    data: RewardItemDocument[];
    total: number;
  }> {
    const skip = page * limit;
    const total = await this.rewardItemModel.countDocuments({});

    const data = await this.rewardItemModel.find({}).limit(limit).skip(skip);

    return {
      data,
      total: total,
    };
  }
}
