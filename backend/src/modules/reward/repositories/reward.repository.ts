import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Reward, RewardDocument } from '../schemas/reward.schema';
import { CreateRewardDto, UpdateRewardDto } from '../dto/reward.dto';

@Injectable()
export class RewardRepository {
  constructor(
    @InjectModel(Reward.name)
    private rewardModel: Model<RewardDocument>,
  ) {}
  async findById(id: string): Promise<RewardDocument> {
    const findDoc = await this.rewardModel.findOne({ _id: id });

    if (!findDoc) {
      throw new BadRequestException('Reward do not found!');
    }

    return findDoc;
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
  ): Promise<{
    data: RewardDocument[];
    total: number;
  }> {
    const skip = page * limit;
    const total = await this.rewardModel.countDocuments({});

    const data = await this.rewardModel.find({}).limit(limit).skip(skip);

    return {
      data,
      total: total,
    };
  }
}
