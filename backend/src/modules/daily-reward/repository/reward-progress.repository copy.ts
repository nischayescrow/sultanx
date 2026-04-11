import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import {
  RewardProgress,
  RewardProgressDocument,
} from '../schemas/reward-progress.schema copy';
import {
  CreateRewardProgressDto,
  UpdateRewardProgressDto,
} from '../dto/create-reward-progress.dto';

@Injectable()
export class RewardProgressRepository {
  constructor(
    @InjectModel(RewardProgress.name)
    private rewardProgressModel: Model<RewardProgressDocument>,
  ) {}

  async create(data: CreateRewardProgressDto): Promise<RewardProgressDocument> {
    const rewardProgress = new this.rewardProgressModel(data);
    return await rewardProgress.save();
  }

  async findById(id: string): Promise<RewardProgressDocument | null> {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid user id!');
    }

    const findDoc = await this.rewardProgressModel.findOne({
      _id: id,
    });

    return findDoc;
  }

  async findByUserId(id: string): Promise<RewardProgressDocument | null> {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid reward id!');
    }

    const findDoc = await this.rewardProgressModel.findOne({
      user_id: id,
    });

    return findDoc;
  }

  async findAll(): Promise<RewardProgressDocument[]> {
    return await this.rewardProgressModel.find({});
  }

  async update(
    id: string,
    data: UpdateRewardProgressDto,
  ): Promise<RewardProgressDocument> {
    const updatedRewardHistory =
      await this.rewardProgressModel.findByIdAndUpdate(
        id,
        { $set: data },
        { returnDocument: 'after' },
      );

    if (!updatedRewardHistory) {
      throw new InternalServerErrorException(
        'Error occured while updating Reward Progress',
      );
    }
    // console.log('updatedRewardHistory: ', updatedRewardHistory);

    return updatedRewardHistory;
  }

  async delete(id: string): Promise<RewardProgressDocument | null> {
    return await this.rewardProgressModel.findByIdAndDelete(id);
  }

  async resetAllUserDailyReward() {
    await this.rewardProgressModel.updateMany(
      {},
      {
        $set: {
          claimedToday: false,
        },
      },
    );
  }
}
