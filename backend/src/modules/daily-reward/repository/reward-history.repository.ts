import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import {
  RewardHistory,
  RewardHistoryDocument,
} from '../schemas/reward-history.schema';
import {
  CreateRewardHistoryDto,
  UpdateRewardHistoryDto,
} from '../dto/create-reward-history.dto';

@Injectable()
export class RewardHistoryRepository {
  constructor(
    @InjectModel(RewardHistory.name)
    private rewardHistoryModel: Model<RewardHistoryDocument>,
  ) {}

  async create(data: CreateRewardHistoryDto): Promise<RewardHistoryDocument> {
    const rewardHistory = new this.rewardHistoryModel(data);
    return await rewardHistory.save();
  }

  async findById(id: string): Promise<RewardHistoryDocument | null> {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid reward hitory document id!');
    }

    const findDoc = await this.rewardHistoryModel.findOne({
      _id: id,
    });

    return findDoc;
  }

  async findByUserId(id: string): Promise<RewardHistoryDocument[] | null> {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid reward hitory document id!');
    }

    const findDoc = await this.rewardHistoryModel.find({
      user_id: id,
    });

    return findDoc;
  }

  async findAll(): Promise<RewardHistoryDocument[]> {
    return await this.rewardHistoryModel.find({});
  }

  async update(
    id: string,
    data: UpdateRewardHistoryDto,
  ): Promise<RewardHistoryDocument | null> {
    const findDoc = await this.findById(id);

    if (!findDoc) {
      return null;
    }

    const updatedRewardHistory =
      await this.rewardHistoryModel.findByIdAndUpdate(
        id,
        { $set: data },
        { returnDocument: 'after' },
      );

    // console.log('updatedRewardHistory: ', updatedRewardHistory);

    return updatedRewardHistory;
  }

  async delete(id: string): Promise<RewardHistoryDocument | null> {
    return await this.rewardHistoryModel.findByIdAndDelete(id);
  }
}
