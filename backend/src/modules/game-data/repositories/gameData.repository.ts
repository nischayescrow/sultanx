import { BadRequestException, Injectable } from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '../../../types/common.type';
import { removeUndefined } from '../../../utils/helperFunctions';
import { GameData, GameDataDocument } from '../schemas/gameData.schema';
import { GameDataPayload } from '../types/gameData.type';

interface GameDataListResult {
  data: MongoEntity<GameData>[];
  total: number;
}

export interface GameDataSearchFilters {
  text?: string;
  source?: number;
  isActive?: boolean;
  assetRefIds?: string[];
}

@Injectable()
export class GameDataRepository {
  constructor(
    @InjectModel(GameData.name)
    private readonly gameDataModel: Model<GameDataDocument>,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameData>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid game data id!');
    }

    const query = this.gameDataModel.findById(id);
    if (projection) query.select(projection);

    const gameData = await query.lean();
    if (!gameData) throwNotFoundException('Game data not found!', id);

    return gameData;
  }

  async findByAssetRefId(assetRefId: string): Promise<MongoEntity<GameData>> {
    if (!isValidObjectId(assetRefId)) {
      throw new BadRequestException('Invalid asset ref id!');
    }

    const gameData = await this.gameDataModel
      .findOne({ assetRefId: new Types.ObjectId(assetRefId) })
      .lean();
    if (!gameData) throwNotFoundException('Game data not found!', assetRefId);
    return gameData;
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
  ): Promise<GameDataListResult> {
    const query = this.gameDataModel.find({});
    if (!all) query.limit(limit).skip(page * limit);

    const [data, total] = await Promise.all([
      query.sort({ createdAt: -1 }).lean(),
      this.gameDataModel.countDocuments({}),
    ]);

    return { data, total };
  }

  async search(
    filters: GameDataSearchFilters = {},
    limit = 10,
    page = 0,
  ): Promise<GameDataListResult> {
    const and: Record<string, unknown>[] = [];
    const text = filters.text?.trim();

    if (text) {
      const or: Record<string, unknown>[] = [];
      if (isValidObjectId(text)) {
        const objectId = new Types.ObjectId(text);
        or.push({ _id: objectId }, { assetRefId: objectId });
      }

      const numericText = Number(text);
      if (Number.isInteger(numericText)) or.push({ source: numericText });

      if (or.length) and.push({ $or: or });
      else and.push({ _id: { $exists: false } });
    }

    if (filters.source !== undefined) and.push({ source: filters.source });
    if (filters.isActive !== undefined)
      and.push({ isActive: filters.isActive });

    if (filters.assetRefIds !== undefined) {
      and.push({
        assetRefId: {
          $in: filters.assetRefIds.map((id) => new Types.ObjectId(id)),
        },
      });
    }

    const filter = and.length ? { $and: and } : {};
    const query = this.gameDataModel
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .skip(page * limit);

    const [data, total] = await Promise.all([
      query.lean(),
      this.gameDataModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async create(data: GameDataPayload): Promise<GameDataDocument> {
    return new this.gameDataModel(data).save();
  }

  async update(
    id: string,
    data: Partial<GameDataPayload>,
  ): Promise<MongoEntity<GameData>> {
    const update: Record<string, unknown> = {
      $set: removeUndefined(data),
    };

    if ('comboItems' in data && data.comboItems === undefined) {
      update.$unset = { comboItems: 1 };
    }

    const gameData = await this.gameDataModel
      .findByIdAndUpdate(id, update, {
        returnDocument: 'after',
      })
      .lean();

    if (!gameData) throwNotFoundException('Game data not found!', id);
    return gameData;
  }

  async deleteById(id: string): Promise<MongoEntity<GameData>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid game data id!');
    }

    const gameData = await this.gameDataModel.findByIdAndDelete(id).lean();
    if (!gameData) throwNotFoundException('Game data not found!', id);

    return gameData;
  }

  async existsByAssetRefId(assetRefId: string): Promise<boolean> {
    if (!isValidObjectId(assetRefId)) return false;
    return Boolean(
      await this.gameDataModel.exists({
        assetRefId: new Types.ObjectId(assetRefId),
      }),
    );
  }

  async existsInComboItems(assetRefId: string): Promise<boolean> {
    if (!isValidObjectId(assetRefId)) return false;
    return Boolean(
      await this.gameDataModel.exists({
        'comboItems.assetRefId': new Types.ObjectId(assetRefId),
      }),
    );
  }

  async existsActiveByAssetRefId(assetRefId: string): Promise<boolean> {
    if (!isValidObjectId(assetRefId)) return false;
    return Boolean(
      await this.gameDataModel.exists({
        assetRefId: new Types.ObjectId(assetRefId),
        isActive: true,
      }),
    );
  }

  async getAllDefaultAssets(
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameData>[]> {
    const ids = process.env.DEFAULT_INVENTORY_ASSETS?.split(',')
      .map((id) => id.trim())
      .filter((id) => isValidObjectId(id));
    const query = this.gameDataModel.find({ _id: { $in: ids ?? [] } });
    if (projection) query.select(projection);
    return query.lean();
  }
}
