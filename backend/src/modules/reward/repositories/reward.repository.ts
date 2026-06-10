import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { Reward, RewardDocument } from '../schemas/reward.schema';
import { CreateRewardDto, UpdateRewardDto } from '../dto/reward.dto';
import { RewardDocPayload } from '../types/reward.type';

@Injectable()
export class RewardRepository {
  constructor(
    @InjectModel(Reward.name)
    private rewardModel: Model<RewardDocument>,
  ) {}

  async create(data: RewardDocPayload): Promise<RewardDocument> {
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

  async search(
    text: string,
    limit: number = 10,
    page: number = 0,
  ): Promise<{ data: RewardDocument[]; total: number }> {
    const skip = page * limit;

    let findQuery: Record<string, any> = {};

    if (isValidObjectId(text)) {
      findQuery = { _id: new Types.ObjectId(text) };
    } else {
      findQuery = {
        currency: {
          name: text,
        },
      };
    }

    const rewards = await this.rewardModel
      .find(findQuery)
      .limit(limit)
      .skip(skip);

    const totalRewards = await this.rewardModel.countDocuments();

    return {
      data: rewards,
      total: totalRewards,
    };
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
  ): Promise<{
    data: RewardDocument[];
    total: number;
  }> {
    const skip = page * limit;

    const rewards = await this.rewardModel.find({}).limit(limit).skip(skip);
    const totalRewards = await this.rewardModel.countDocuments({});

    return {
      data: rewards,
      total: totalRewards,
    };
  }

  async update(
    id: string,
    data: Partial<RewardDocPayload>,
  ): Promise<RewardDocument> {
    const findDoc = await this.findById(id);

    if (data.reward_type === 0 || findDoc.reward_type === 0) {
      await this.rewardModel.findByIdAndUpdate(id, {
        $unset: { currency: '' },
      });
    }

    if (data.reward_type === 1 || findDoc.reward_type === 1) {
      await this.rewardModel.findByIdAndUpdate(id, { $unset: { item_id: '' } });
    }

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
