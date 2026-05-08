import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  RewardTrnx,
  RewardTrnxDocument,
} from '../schemas/reward-transaction.schema';
import {
  CreateRewardTrxnDto,
  UpdateRewardTrxnDto,
} from '../dto/reward-transaction.dto';

@Injectable()
export class RewardTrxnRepository {
  constructor(
    @InjectModel(RewardTrnx.name)
    private rewardTrxnModel: Model<RewardTrnxDocument>,
  ) {}

  async create(data: CreateRewardTrxnDto): Promise<RewardTrnxDocument> {
    const doc = new this.rewardTrxnModel(data);
    return await doc.save();
  }

  async findById(id: string): Promise<RewardTrnxDocument> {
    const findDoc = await this.rewardTrxnModel.findOne({ _id: id });

    if (!findDoc) {
      throw new BadRequestException('Reward transaction do not found!');
    }

    return findDoc;
  }

  async findByUserId(
    user_id: string,
    cycle_id?: string,
  ): Promise<RewardTrnxDocument[]> {
    const query = cycle_id ? { user_id } : { user_id, cycle_id };

    const findDocs = await this.rewardTrxnModel.find(query);

    if (!findDocs) {
      throw new BadRequestException('Reward transaction do not found!');
    }

    return findDocs;
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
  ): Promise<{
    data: RewardTrnxDocument[];
    total: number;
  }> {
    const skip = page * limit;
    const total = await this.rewardTrxnModel.countDocuments({});

    const data = await this.rewardTrxnModel.find({}).limit(limit).skip(skip);

    return {
      data,
      total: total,
    };
  }

  async update(
    id: string,
    data: UpdateRewardTrxnDto,
  ): Promise<RewardTrnxDocument> {
    const updated = await this.rewardTrxnModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating Achievement!',
      );
    }

    return updated;
  }

  async delete(id: string): Promise<RewardTrnxDocument> {
    const deleted = await this.rewardTrxnModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Achievement!',
      );
    }

    return deleted;
  }
}
