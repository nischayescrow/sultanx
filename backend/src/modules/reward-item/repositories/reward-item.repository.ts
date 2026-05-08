import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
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

  async create(data: CreateRewardItemDto): Promise<RewardItemDocument> {
    const doc = new this.rewardItemModel(data);
    return await doc.save();
  }

  async findById(id: string): Promise<RewardItemDocument> {
    const findDoc = await this.rewardItemModel.findOne({ _id: id });

    if (!findDoc) {
      throw new NotFoundException('Reward Item do not found!');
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

  async update(
    id: string,
    data: UpdateRewardItemDto,
  ): Promise<RewardItemDocument> {
    const updated = await this.rewardItemModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating Reward Item!',
      );
    }

    return updated;
  }

  async delete(id: string): Promise<RewardItemDocument> {
    const deleted = await this.rewardItemModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Reward Item!',
      );
    }

    return deleted;
  }
}
