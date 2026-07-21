import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import {
  CreateRewardProgressDto,
  UpdateRewardProgressDto,
} from '../dto/create-reward-progress.dto';
import {
  RewardProgress,
  RewardProgressDocument,
} from '../schemas/reward-progress.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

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

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RewardProgress>> {
    const query = this.rewardProgressModel.findOne({
      _id: id,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Daily reward progress document do not found!', id);
      throw new NotFoundException(
        'Daily reward progress document do not found!',
      );
    }

    return findDoc;
  }

  async findByUserId(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RewardProgress>> {
    const query = this.rewardProgressModel.findOne({
      userId: id,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Daily reward progress document do not found!', id);
      throw new NotFoundException(
        'Daily reward progress document do not found!',
      );
    }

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
        {
          returnDocument: 'after',
        },
      );

    if (!updatedRewardHistory) {
      throw new InternalServerErrorException(
        'Error occured while updating Reward Progress',
      );
    }

    return updatedRewardHistory;
  }

  async delete(id: string): Promise<RewardProgressDocument> {
    const deleted = await this.rewardProgressModel.findByIdAndDelete(id, {
      returnDocument: 'after',
    });

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Reward Progress',
      );
    }

    return deleted;
  }

  async deleteByUserId(userId: string) {
    return await this.rewardProgressModel.deleteMany({
      userId,
    });
  }
}
