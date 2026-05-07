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

  async create(data: CreateRewardDto): Promise<RewardDocument> {
    const doc = new this.rewardModel(data);
    return await doc.save();
  }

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

  async update(id: string, data: UpdateRewardDto): Promise<RewardDocument> {
    const updated = await this.rewardModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating Reward!',
      );
    }

    return updated;
  }

  async delete(id: string): Promise<RewardDocument> {
    const deleted = await this.rewardModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Reward!',
      );
    }

    return deleted;
  }
}
