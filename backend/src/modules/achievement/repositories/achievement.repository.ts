import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, ProjectionType, Types } from 'mongoose';
import {
  Achievement,
  AchievementDocument,
} from '../schemas/achievement.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { localizeFields } from '@/modules/localization/localization.service';
import { AchievementDocWithAssetType } from '../types/achievement.type';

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

  async findByIdWithAssetData(
    id: string,
    lang: Language,
  ): Promise<AchievementDocWithAssetType> {
    const result: AchievementDocWithAssetType[] =
      await this.achievementModel.aggregate([
        { $match: { _id: new Types.ObjectId(id) } },
        {
          $lookup: {
            from: 'gameData',
            localField: 'rewardId',
            foreignField: '_id',
            as: 'gameData',
          },
        },
        { $unwind: '$gameData' },
        {
          $lookup: {
            from: 'assetData',
            localField: 'gameData.assetRefId',
            foreignField: '_id',
            as: 'assetData',
          },
        },
        { $unwind: '$assetData' },
        {
          $project: {
            _id: 1,
            name: `$name.${lang}`,
            requiredTask: `$requiredTask.${lang}`,
            requiredAmount: 1,
            assetName: `$assetData.assetName.${lang}`,
            assetId: `$assetData.assetId`,
            assetType: `$assetData.assetType`,
          },
        },
      ]);

    if (!result || result.length === 0) {
      console.log('Achievement with reward do not found!', id);
      throw new NotFoundException('Achievement with reward do not found!');
    }

    return result[0];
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
