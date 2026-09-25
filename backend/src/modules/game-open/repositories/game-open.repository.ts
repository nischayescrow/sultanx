import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { GameOpenLog, GameOpenLogDocument } from '../schemas/game-open.schema';
import { UpdateGameOpenLogDto } from '../dto/create-game-open.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class GameOpenLogRepository {
  constructor(
    @InjectModel(GameOpenLog.name)
    private gameOpenLogModel: Model<GameOpenLogDocument>,
  ) {}

  /**
   * Race-safe daily open: upsert by userId + openDay, bump lastOpenedAt.
   */
  async upsertDailyOpen(data: {
    userId: string;
    openDay: string;
    lastOpenedAt: Date;
  }): Promise<GameOpenLogDocument> {
    const updated = await this.gameOpenLogModel.findOneAndUpdate(
      { userId: data.userId, openDay: data.openDay },
      {
        $set: { lastOpenedAt: data.lastOpenedAt },
        $setOnInsert: {
          userId: data.userId,
          openDay: data.openDay,
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );

    if (!updated) {
      throw new NotFoundException('Game open log upsert failed!');
    }

    return updated;
  }

  /** Queries logs for a user with optional `lastOpenedAt` range filters. */
  async findByUserId(
    userId: string,
    min?: Date,
    max?: Date,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameOpenLog>[]> {
    const findQuery: {
      userId: string;
      lastOpenedAt?: {
        $gte?: Date;
        $lte?: Date;
      };
    } = { userId };

    if (min && max) {
      findQuery.lastOpenedAt = {
        $gte: min,
        $lte: max,
      };
    } else if (min) {
      findQuery.lastOpenedAt = {
        $gte: min,
      };
    } else if (max) {
      findQuery.lastOpenedAt = {
        $lte: max,
      };
    }

    const query = this.gameOpenLogModel.find(findQuery);

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Loads one open log by Mongo id. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameOpenLog>> {
    const query = this.gameOpenLogModel.findOne({
      _id: id,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Game open log do not found!', id);
      throw new NotFoundException('Game open log do not found!');
    }

    return findDoc;
  }

  /** Returns every open log document. */
  async findAll(
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameOpenLog>[]> {
    const query = this.gameOpenLogModel.find({});

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Updates fields on an existing open log. */
  async update(
    id: string,
    data: UpdateGameOpenLogDto,
  ): Promise<GameOpenLogDocument | null> {
    return await this.gameOpenLogModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });
  }

  /** Deletes an open log by id. */
  async delete(id: string): Promise<GameOpenLogDocument | null> {
    return await this.gameOpenLogModel.findByIdAndDelete(id);
  }

  /** Deletes all open logs for a user. */
  async deleteByUserId(userId: string) {
    return await this.gameOpenLogModel.deleteMany({
      userId,
    });
  }
}
