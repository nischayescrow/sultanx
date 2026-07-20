import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import {
  GameOpenLog,
  GameOpenLogDocument,
} from '../schemas/game-open.schema';
import { GameOpenLogPayload } from '../types/game-open.type';

interface GameOpenLogListResult {
  data: MongoEntity<GameOpenLog>[];
  total: number;
}

@Injectable()
export class GameOpenLogRepository {
  constructor(
    @InjectModel(GameOpenLog.name)
    private readonly gameOpenLogModel: Model<GameOpenLogDocument>,
  ) {}

  async create(data: GameOpenLogPayload): Promise<GameOpenLogDocument> {
    return new this.gameOpenLogModel(data).save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameOpenLog>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid game open log id!');
    }

    const query = this.gameOpenLogModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    const log = await query.lean();

    if (!log) {
      throwNotFoundException('Game open log not found!', id);
    }

    return log;
  }

  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameOpenLog>[]> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const query = this.gameOpenLogModel
      .find({ userId })
      .sort({ lastOpenedAt: -1, _id: -1 });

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
  ): Promise<GameOpenLogListResult> {
    const query = this.gameOpenLogModel
      .find({})
      .sort({ lastOpenedAt: -1, _id: -1 });

    if (!all) {
      query.limit(limit).skip(page * limit);
    }

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.gameOpenLogModel.countDocuments({}),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<GameOpenLogListResult> {
    const searchQuery = isValidObjectId(text)
      ? {
          $or: [
            { _id: new Types.ObjectId(text) },
            { userId: new Types.ObjectId(text) },
          ],
        }
      : { _id: null };

    const query = this.gameOpenLogModel
      .find(searchQuery)
      .sort({ lastOpenedAt: -1, _id: -1 })
      .limit(limit)
      .skip(page * limit);

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.gameOpenLogModel.countDocuments(searchQuery),
    ]);

    return { data, total };
  }

  async update(
    id: string,
    data: Partial<GameOpenLogPayload>,
  ): Promise<MongoEntity<GameOpenLog>> {
    const log = await this.gameOpenLogModel
      .findByIdAndUpdate(
        id,
        { $set: removeUndefined(data) },
        { returnDocument: 'after' },
      )
      .lean();

    if (!log) {
      throwNotFoundException('Game open log not found!', id);
    }

    return log;
  }

  async deleteById(id: string): Promise<MongoEntity<GameOpenLog>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid game open log id!');
    }

    const log = await this.gameOpenLogModel.findByIdAndDelete(id).lean();

    if (!log) {
      throwNotFoundException('Game open log not found!', id);
    }

    return log;
  }

  async deleteByUserId(userId: string): Promise<number> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const result = await this.gameOpenLogModel.deleteMany({ userId });
    return result.deletedCount;
  }
}
