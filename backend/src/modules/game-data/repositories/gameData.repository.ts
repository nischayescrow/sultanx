import { BadRequestException, Injectable } from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { Car, CarDocument, CarStatus } from '../../car/schemas/car.schema';
import { MongoEntity, MongoProjection } from '../../../types/common.type';
import { removeUndefined } from '../../../utils/helperFunctions';
import { GameData, GameDataDocument } from '../schemas/gameData.schema';
import { GameDataPayload } from '../types/gameData.type';

interface GameDataListResult {
  data: MongoEntity<GameData>[];
  total: number;
}

@Injectable()
export class GameDataRepository {
  constructor(
    @InjectModel(GameData.name)
    private readonly gameDataModel: Model<GameDataDocument>,
    @InjectModel(Car.name)
    private readonly carModel: Model<CarDocument>,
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
    text: string,
    limit = 10,
    page = 0,
  ): Promise<GameDataListResult> {
    const or: Record<string, unknown>[] = [];
    if (isValidObjectId(text)) {
      const objectId = new Types.ObjectId(text);
      or.push({ _id: objectId }, { assetRefId: objectId });
    }

    const numericText = Number(text);
    if (Number.isInteger(numericText)) or.push({ source: numericText });
    const filter = or.length ? { $or: or } : { _id: { $exists: false } };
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
    const gameData = await this.gameDataModel
      .findByIdAndUpdate(
        id,
        { $set: removeUndefined(data) },
        { returnDocument: 'after' },
      )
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

  async carExists(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    return Boolean(
      await this.carModel.exists({ _id: id, status: CarStatus.ACTIVE }),
    );
  }

  async existsByAssetRefId(assetRefId: string): Promise<boolean> {
    if (!isValidObjectId(assetRefId)) return false;
    return Boolean(
      await this.gameDataModel.exists({
        assetRefId: new Types.ObjectId(assetRefId),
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

  async existsByCarRefId(carRefId: string): Promise<boolean> {
    if (!isValidObjectId(carRefId)) return false;
    return Boolean(
      await this.gameDataModel.exists({
        'metaData.carRefId': new Types.ObjectId(carRefId),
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
