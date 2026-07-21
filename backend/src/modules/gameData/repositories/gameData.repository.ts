import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  GameData,
  GameDataDocument,
  GameDataSource,
} from '../schemas/gameData.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { GameDataPopDocType } from '../types/gameData.type';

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
