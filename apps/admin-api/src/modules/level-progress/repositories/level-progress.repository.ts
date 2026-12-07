import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import {
  LevelProgress,
  LevelProgressDocument,
} from '../schemas/level-progress.schema';

@Injectable()
export class LevelProgressRepository {
  constructor(
    @InjectModel(LevelProgress.name)
    private readonly levelProgressModel: Model<LevelProgressDocument>,
  ) {}

  async deleteByUserId(userId: string): Promise<number> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const result = await this.levelProgressModel.deleteMany({ userId });
    return result.deletedCount ?? 0;
  }
}
