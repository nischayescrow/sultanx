import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, ProjectionType } from 'mongoose';
import {
  Achievement,
  AchievementDocument,
} from '../schemas/achievement.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { localizeFields } from '@/modules/localization/localization.service';

@Injectable()
export class AchievementRepository {
  constructor(
    @InjectModel(Achievement.name)
    private achievementModel: Model<AchievementDocument>,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Achievement>> {
    const query = this.achievementModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Achievement do not found!', id);
      throw new NotFoundException('Achievement !');
    }

    return findDoc;
  }

  // async findByGameMode(
  //   id: string,
  //   projection?: MongoProjection,
  // ): Promise<MongoEntity<Achievement>[]> {
  //   const query = this.achievementModel.find({ gameMode: id });

  //   if (projection) {
  //     query.select(projection);
  //   }

  //   const findDos = await query.lean();

  //   return findDos;
  // }

  async findAll(
    projection?: MongoProjection,
  ): Promise<MongoEntity<Achievement>[]> {
    const query = this.achievementModel.find({});

    if (projection) {
      query.select(projection);
    }

    const data = await query.lean();

    return data;
  }
}
