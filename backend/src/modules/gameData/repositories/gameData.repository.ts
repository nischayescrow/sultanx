import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  GameData,
  GameDataDocument,
  GameDataSource,
} from '../schemas/gameData.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import {
  GameDataAssetInfoType,
  GameDataPopDocType,
} from '../types/gameData.type';
import { AssetType } from '@/modules/assetData/schemas/assetData.schema';

@Injectable()
export class GameDataRepository {
  constructor(
    @InjectModel(GameData.name)
    private gameDataModel: Model<GameDataDocument>,
  ) {}
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameData>> {
    const query = this.gameDataModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('GameDataId: ', id);
      throw new NotFoundException('Game data do not found!');
    }

    return findDoc;
  }

  /**
   * Batch-load gameData + assetData for many reward ids in one aggregation
   * (same pattern as AchievementRepository.findByIdWithAssetData).
   */
  async findByIdsWithAssetData(
    ids: string[],
  ): Promise<GameDataAssetInfoType[]> {
    if (!ids.length) return [];

    const objectIds = [
      ...new Set(ids.filter((id) => Types.ObjectId.isValid(id))),
    ].map((id) => new Types.ObjectId(id));

    if (!objectIds.length) return [];

    const result: Array<{
      _id: Types.ObjectId;
      assetType: AssetType;
      assetId: number;
    }> = await this.gameDataModel.aggregate([
      { $match: { _id: { $in: objectIds } } },
      {
        $lookup: {
          from: 'assetData',
          localField: 'assetRefId',
          foreignField: '_id',
          as: 'assetData',
        },
      },
      { $unwind: '$assetData' },
      {
        $project: {
          _id: 1,
          assetType: '$assetData.assetType',
          assetId: '$assetData.assetId',
        },
      },
    ]);

    return result.map((row) => ({
      gameDataId: String(row._id),
      assetType: row.assetType,
      assetId: row.assetId,
    }));
  }

  async findByAssetId(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameData>> {
    const query = this.gameDataModel.findOne({ assetRefId: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('GameDataId: ', id);
      throw new NotFoundException('Game data do not found!');
    }

    return findDoc;
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
    projection?: MongoProjection,
  ): Promise<{
    data: MongoEntity<GameData>[];
    total: number;
  }> {
    const skip = page * limit;
    const total = await this.gameDataModel.countDocuments({});

    const query = this.gameDataModel.find({}).limit(limit).skip(skip);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return {
      data: findDoc,
      total: total,
    };
  }

  async getAllDefaultAssets(
    projection?: MongoProjection,
  ): Promise<GameDataPopDocType[]> {
    const query = this.gameDataModel
      .find({ source: GameDataSource.DEFAULT_SYSTEM, isActive: true })
      .populate('assetRefId');

    if (projection) {
      query.select(projection);
    }

    const findDocs = await query.lean<GameDataPopDocType[]>();

    return findDocs as GameDataPopDocType[];
  }
}
