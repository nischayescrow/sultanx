import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  PlayerLevel,
  PlayerLevelDocument,
  PlayerLevelStatus,
} from '../schemas/playerLevel.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { AllLevelDocType } from '../types/playerLevel.type';

@Injectable()
export class PlayerLevelRepository {
  constructor(
    @InjectModel(PlayerLevel.name)
    private plLevelModel: Model<PlayerLevelDocument>,
  ) {}
  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerLevel>> {
    const query = this.plLevelModel.findOne({
      _id: id,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Level do not found!', id);
      throw new NotFoundException('Level do not found!');
    }

    return findDoc;
  }

  /** Queries records by By Level Nos. */
  async findByLevelNos(
    levels: number[],
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerLevel>[]> {
    if (!levels.length) return [];

    const query = this.plLevelModel.find({
      level: { $in: levels },
    });

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  /** Queries records by By Level No. */
  async findByLevelNo(
    level: number,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerLevel>> {
    const query = this.plLevelModel.findOne({
      level,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Level do not found!', level);
      throw new NotFoundException('Level do not found!');
    }

    return findDoc;
  }

  /** Paginated or full list with optional Redis cache. */
  async findAll(
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerLevel>[]> {
    const query = this.plLevelModel.find({}).sort({ level: 1 });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  /** Paginated or full list with optional Redis cache. */
  async findAllWithGameData(lang: Language): Promise<AllLevelDocType[]> {
    const findDocs: AllLevelDocType[] = await this.plLevelModel.aggregate([
      {
        $match: {
          status: PlayerLevelStatus.ACTIVE,
        },
      },
      {
        $lookup: {
          from: 'gameData',
          localField: 'rewardId',
          foreignField: '_id',
          as: 'gd',
        },
      },
      {
        $unwind: '$gd',
      },
      {
        $lookup: {
          from: 'assetData',
          localField: 'gd.assetRefId',
          foreignField: '_id',
          as: 'ad',
        },
      },
      {
        $unwind: '$ad',
      },
      {
        $sort: {
          level: 1,
        },
      },
      {
        $project: {
          _id: 0,
          level: 1,
          levelName: {
            $getField: {
              field: lang,
              input: '$displayName',
            },
          },
          reward_type: '$ad.assetType',
          reward_name: {
            $getField: {
              field: lang,
              input: '$ad.assetName',
            },
          },
          reward_image_no: '$ad.assetId',
          quantity: '$gd.quantity',
        },
      },
    ]);

    return findDocs;
  }
}
