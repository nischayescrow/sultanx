import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { escapeRegex, removeUndefined } from '@/utils/helperFunctions';
import {
  GameDataTrxn,
  GameDataTrxnDocument,
} from '../schemas/game-data-transaction.schema';
import { GameDataTrxnPayload } from '../types/game-data-transaction.type';
import { AssetType } from '../../asset-data/schemas/assetData.schema';

interface GameDataTrxnListResult {
  data: MongoEntity<GameDataTrxn>[];
  total: number;
}

@Injectable()
export class GameDataTrxnRepository {
  constructor(
    @InjectModel(GameDataTrxn.name)
    private readonly gameDataTrxnModel: Model<GameDataTrxnDocument>,
  ) {}

  async create(data: GameDataTrxnPayload): Promise<GameDataTrxnDocument> {
    return new this.gameDataTrxnModel(data).save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameDataTrxn>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid game data transaction id!');
    }

    const query = this.gameDataTrxnModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    const transaction = await query.lean();

    if (!transaction) {
      throwNotFoundException('Game data transaction not found!', id);
    }

    return transaction;
  }

  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameDataTrxn>[]> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const query = this.gameDataTrxnModel
      .find({ userId })
      .sort({ createdAt: -1, _id: -1 });

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
    projection?: MongoProjection,
  ): Promise<GameDataTrxnListResult> {
    const query = this.gameDataTrxnModel
      .find({})
      .sort({ createdAt: -1, _id: -1 });

    if (!all) {
      query.limit(limit).skip(page * limit);
    }

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.gameDataTrxnModel.countDocuments({}),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<GameDataTrxnListResult> {
    const or: Record<string, unknown>[] = [
      { 'assetName.en': { $regex: escapeRegex(text), $options: 'i' } },
      { assetType: { $regex: escapeRegex(text), $options: 'i' } },
    ];

    if (isValidObjectId(text)) {
      or.push(
        { _id: new Types.ObjectId(text) },
        { userId: new Types.ObjectId(text) },
      );
    }

    const numericText = Number(text);
    if (Number.isInteger(numericText)) {
      or.push({ assetId: numericText }, { source: numericText });
    }

    const searchQuery = { $or: or };
    const query = this.gameDataTrxnModel
      .find(searchQuery)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .skip(page * limit);

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.gameDataTrxnModel.countDocuments(searchQuery),
    ]);

    return { data, total };
  }

  async update(
    id: string,
    data: Partial<GameDataTrxnPayload>,
  ): Promise<MongoEntity<GameDataTrxn>> {
    const update: Record<string, unknown> = {
      $set: removeUndefined(data),
    };

    if (
      data.assetType !== undefined &&
      data.assetType !== AssetType.CURRENCY
    ) {
      update.$unset = { currencyType: 1 };
    }

    const transaction = await this.gameDataTrxnModel
      .findByIdAndUpdate(id, update, {
        returnDocument: 'after',
        runValidators: true,
      })
      .lean();

    if (!transaction) {
      throwNotFoundException('Game data transaction not found!', id);
    }

    return transaction;
  }

  async deleteById(id: string): Promise<MongoEntity<GameDataTrxn>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid game data transaction id!');
    }

    const transaction = await this.gameDataTrxnModel.findByIdAndDelete(id).lean();

    if (!transaction) {
      throwNotFoundException('Game data transaction not found!', id);
    }

    return transaction;
  }

  async deleteByUserId(userId: string): Promise<number> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const result = await this.gameDataTrxnModel.deleteMany({ userId });
    return result.deletedCount;
  }
}
