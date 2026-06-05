import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  Achievement,
  AchievementDocument,
} from '../schemas/achievement.schema';

@Injectable()
export class AchievementRepository {
  constructor(
    @InjectModel(Achievement.name)
    private achievementModel: Model<AchievementDocument>,
  ) {}

  async findById(id: string): Promise<AchievementDocument> {
    const findDoc = await this.achievementModel.findOne({ _id: id });

    if (!findDoc) {
      throw new BadRequestException('Achievement do not found!');
    }

    return findDoc;
  }

  async findByGameMode(id: string): Promise<AchievementDocument[]> {
    const findDos = await this.achievementModel.find({ game_mode: id });

    return findDos;
  }

  async findAll(): Promise<AchievementDocument[]> {
    const data = await this.achievementModel.find({});

    return data;
  }
}
