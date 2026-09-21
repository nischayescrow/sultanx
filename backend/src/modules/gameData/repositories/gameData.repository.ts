import { Injectable, NotFoundException } from '@nestjs/common';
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
import { CreateGameDataDto, UpdateGameDataDto } from '../dto/gameData.dto';

@Injectable()
export class GameDataRepository {
  constructor(
    @InjectModel(GameData.name)
    private gameDataModel: Model<GameDataDocument>,
  ) {}

  /** Persists a new GameData document. */
  async create(data: CreateGameDataDto): Promise<GameDataDocument> {
    const doc = new this.gameDataModel(data);
    return await doc.save();
  }

  /** Loads GameData by id; strips comboItems unless explicitly requested. */
  async findById(
    id: string,
    projection?: MongoProjection,
    includeComboItems = false,
  ): Promise<MongoEntity<GameData>> {
    const query = this.gameDataModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
      const isInclusion = Object.values(projection).some((v) => v === 1);
      // Inclusion projections already omit comboItems unless listed
      if (!includeComboItems && !isInclusion) {
        query.select({ comboItems: 0 });
      }
    } else if (!includeComboItems) {
      query.select({ comboItems: 0 });
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('GameDataId: ', id);
      throw new NotFoundException('Game data do not found!');
    }

    return findDoc;
  }

  /** Finds rewards linked to any of the given AssetData ids. */
  async findByAssetRefIds(
    assetRefIds: string[],
  ): Promise<MongoEntity<GameData>[]> {
    if (!assetRefIds.length) return [];

    const objectIds = [
      ...new Set(assetRefIds.filter((id) => Types.ObjectId.isValid(id))),
    ].map((id) => new Types.ObjectId(id));

    if (!objectIds.length) return [];

    return await this.gameDataModel
      .find({ assetRefId: { $in: objectIds } })
      .select({ comboItems: 0 })
      .lean();
  }

  /** Bulk load by _id; missing ids are simply absent from the result. */
  async findByIds(
    ids: string[],
    includeComboItems = false,
  ): Promise<MongoEntity<GameData>[]> {
    if (!ids.length) return [];

    const objectIds = [
      ...new Set(ids.filter((id) => Types.ObjectId.isValid(id))),
    ].map((id) => new Types.ObjectId(id));

    if (!objectIds.length) return [];

    const query = this.gameDataModel.find({ _id: { $in: objectIds } });
    if (!includeComboItems) {
      query.select({ comboItems: 0 });
    }

    return await query.lean();
  }

  /** Aggregate fallback: GameData ids joined to asset type/id via $lookup. */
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

  /** Paginated query over all GameData rows. */
  async findAll(
    limit: number = 10,
    page: number = 0,
    projection?: MongoProjection,
    includeComboItems = false,
  ): Promise<{
    data: MongoEntity<GameData>[];
    total: number;
  }> {
    const skip = page * limit;
    const total = await this.gameDataModel.countDocuments({});

    const query = this.gameDataModel.find({}).limit(limit).skip(skip);

    if (projection) {
      query.select(projection);
      const isInclusion = Object.values(projection).some((v) => v === 1);
      if (!includeComboItems && !isInclusion) {
        query.select({ comboItems: 0 });
      }
    } else if (!includeComboItems) {
      query.select({ comboItems: 0 });
    }

    const findDoc = await query.lean();

    return {
      data: findDoc,
      total: total,
    };
  }

  /** Active default-system rewards with populated asset references. */
  async getAllDefaultAssets(
    projection?: MongoProjection,
    includeComboItems = false,
  ): Promise<GameDataPopDocType[]> {
    const query = this.gameDataModel
      .find({ source: GameDataSource.DEFAULT_SYSTEM, isActive: true })
      .populate('assetRefId');

    if (projection) {
      query.select(projection);
      const isInclusion = Object.values(projection).some((v) => v === 1);
      if (!includeComboItems && !isInclusion) {
        query.select({ comboItems: 0 });
      }
    } else if (!includeComboItems) {
      query.select({ comboItems: 0 });
    }

    const findDocs = await query.lean<GameDataPopDocType[]>();

    return findDocs as GameDataPopDocType[];
  }

  /** Applies an update to a GameData document. */
  async update(id: string, data: UpdateGameDataDto): Promise<GameDataDocument> {
    const updated = await this.gameDataModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new NotFoundException('Game data do not found!');
    }

    return updated;
  }

  /** Deletes a GameData document by id. */
  async delete(id: string): Promise<GameDataDocument> {
    const deleted = await this.gameDataModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new NotFoundException('Game data do not found!');
    }

    return deleted;
  }
}
