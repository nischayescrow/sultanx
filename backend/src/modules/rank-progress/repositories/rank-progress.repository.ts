import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  RankProgress,
  RankProgressDocument,
} from '../schemas/rank-progress.schema';
import {
  CreateRankProgressDto,
  UpdateRankProgressDto,
} from '../dto/create-rank-progress.dto';

@Injectable()
export class RankProgressRepository {
  constructor(
    @InjectModel(RankProgress.name)
    private rankProgressModel: Model<RankProgressDocument>,
  ) {}

  async create(data: CreateRankProgressDto): Promise<RankProgressDocument> {
    const user = new this.rankProgressModel(data);
    return await user.save();
  }

  async findByUserId(user_id: string): Promise<RankProgressDocument[]> {
    const findDoc = await this.rankProgressModel.find({ user_id });

    if (!findDoc) {
      throw new BadRequestException('Rank progress document do not found!');
    }

    return findDoc;
  }

  async findById(id: string): Promise<RankProgressDocument> {
    const findDoc = await this.rankProgressModel.findOne({ _id: id });

    if (!findDoc) {
      throw new BadRequestException('Rank progress document do not found!');
    }

    return findDoc;
  }

  async update(
    id: string,
    data: UpdateRankProgressDto,
  ): Promise<RankProgressDocument> {
    const updated = await this.rankProgressModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating Rank progress!',
      );
    }

    return updated;
  }

  async delete(id: string): Promise<RankProgressDocument> {
    const deleted = await this.rankProgressModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Rank progress!',
      );
    }

    return deleted;
  }
}
