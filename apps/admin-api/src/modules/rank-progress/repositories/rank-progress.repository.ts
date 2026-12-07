import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import {
  RankProgress,
  RankProgressDocument,
} from '../schemas/rank-progress.schema';

@Injectable()
export class RankProgressRepository {
  constructor(
    @InjectModel(RankProgress.name)
    private readonly rankProgressModel: Model<RankProgressDocument>,
  ) {}

  async deleteByUserId(userId: string): Promise<number> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const result = await this.rankProgressModel.deleteMany({ userId });
    return result.deletedCount ?? 0;
  }
}
