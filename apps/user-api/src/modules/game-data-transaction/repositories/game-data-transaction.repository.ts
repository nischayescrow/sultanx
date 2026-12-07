import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  GameDataTrxn,
  GameDataTrxnDocument,
} from '../schemas/game-data-transaction.schema';
import { CreateGameDataTrxnDto } from '../dto/game-data-transaction.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { GameDataSource } from '@/modules/gameData/schemas/gameData.schema';

function isDuplicateKeyError(error: unknown): boolean {
  return (error as { code?: number })?.code === 11000;
}

@Injectable()
export class GameDataTrxnRepository {
  private readonly logger = new Logger(GameDataTrxnRepository.name);

  constructor(
    @InjectModel(GameDataTrxn.name)
    private gameDataTrxnModel: Model<GameDataTrxnDocument>,
  ) {}

  /** Inserts a game-data transaction document (optional preset `_id` for idempotency). */
  async create(
    data: CreateGameDataTrxnDto & { _id?: string },
  ): Promise<GameDataTrxnDocument> {
    const doc = new this.gameDataTrxnModel(data);
    return await doc.save();
  }

  /**
   * Inserts when `_id` is new; returns null when the row already exists (E11000).
   * Used so grant can be audit-first and idempotent under retries.
   */
  async createIfAbsent(
    data: CreateGameDataTrxnDto & { _id?: string },
  ): Promise<GameDataTrxnDocument | null> {
    try {
      return await this.create(data);
    } catch (error) {
      if (data._id && isDuplicateKeyError(error)) {
        return null;
      }
      throw error;
    }
  }

  /** Returns a hydrated Mongoose document when checking idempotent inserts. */
  async findDocumentById(id: string): Promise<GameDataTrxnDocument | null> {
    if (!id || !Types.ObjectId.isValid(id)) {
      return null;
    }
    return this.gameDataTrxnModel.findById(id);
  }

  /** True when the user already has at least one row for the given source. */
  async existsByUserIdAndSource(
    userId: string,
    source: GameDataSource,
  ): Promise<boolean> {
    if (!userId || !Types.ObjectId.isValid(userId)) {
      return false;
    }

    const found = await this.gameDataTrxnModel.exists({
      userId: new Types.ObjectId(userId),
      source,
    });

    return !!found;
  }

  /** Loads a lean transaction by id; throws if not found. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameDataTrxn>> {
    if (!id || !Types.ObjectId.isValid(id)) {
      this.logger.warn(`Game data transaction id is invalid: "${id}"`);
      throw new NotFoundException('Game data transaction not found!');
    }

    const query = this.gameDataTrxnModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      this.logger.warn(`Game data transaction not found for id=${id}`);
      throw new NotFoundException('Game data transaction not found!');
    }

    return findDoc;
  }

  /** Paginated listing of all transaction documents. */
  async findAll(
    limit: number = 10,
    page: number = 0,
    projection?: MongoProjection,
  ): Promise<{
    data: MongoEntity<GameDataTrxn>[];
    total: number;
  }> {
    const skip = page * limit;
    const total = await this.gameDataTrxnModel.countDocuments({});

    const query = this.gameDataTrxnModel.find({}).limit(limit).skip(skip);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return {
      data: findDoc,
      total: total,
    };
  }

  /** Deletes every transaction belonging to a user. */
  async deleteByUserId(userId: string) {
    return await this.gameDataTrxnModel.deleteMany({
      userId,
    });
  }

  /** Deletes one transaction by id (grant failure compensation). */
  async deleteById(id: string): Promise<boolean> {
    if (!id || !Types.ObjectId.isValid(id)) {
      return false;
    }

    const deleted = await this.gameDataTrxnModel.findByIdAndDelete(id);
    return !!deleted;
  }

  /** Deletes many transactions by id (batch grant failure compensation). */
  async deleteByIds(ids: string[]): Promise<void> {
    const objectIds = [
      ...new Set(ids.filter((id) => !!id && Types.ObjectId.isValid(id))),
    ].map((id) => new Types.ObjectId(id));

    if (!objectIds.length) return;

    await this.gameDataTrxnModel.deleteMany({ _id: { $in: objectIds } });
  }
}
