import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  Achievement,
  AchievementDocument,
} from '../schemas/achievement.schema';
import {
  CreateAchievementDto,
  UpdateAchievementDto,
} from '../dto/achievement.dto';

@Injectable()
export class AchievementRepository {
  constructor(
    @InjectModel(Achievement.name)
    private achievementModel: Model<AchievementDocument>,
  ) {}

  async create(data: CreateAchievementDto): Promise<AchievementDocument> {
    const doc = new this.achievementModel(data);
    return await doc.save();
  }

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

  async findAll(
    limit: number = 10,
    page: number = 0,
  ): Promise<{
    data: AchievementDocument[];
    total: number;
  }> {
    const skip = page * limit;
    const total = await this.achievementModel.countDocuments({});

    const data = await this.achievementModel.find({}).limit(limit).skip(skip);

    return {
      data,
      total: total,
    };
  }

  async update(
    id: string,
    data: UpdateAchievementDto,
  ): Promise<AchievementDocument> {
    const updated = await this.achievementModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating Achievement!',
      );
    }

    return updated;
  }

  async delete(id: string): Promise<AchievementDocument> {
    const deleted = await this.achievementModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Achievement!',
      );
    }

    return deleted;
  }
}
