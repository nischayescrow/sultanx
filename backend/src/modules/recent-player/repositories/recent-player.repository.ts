import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  RecentPlayer,
  RecentPlayerDocument,
} from '../schemas/recent-player.schema';
import {
  CreateRecentPlayerDto,
  UpdateRecentPlayerDto,
} from '../dto/create-recent-player.dto';
import { toDotNotation } from '@/utils/helperFunctions';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class RecentPlayerRepository {
  constructor(
    @InjectModel(RecentPlayer.name)
    private readonly recentPlayerModel: Model<RecentPlayerDocument>,
  ) {}

  async create(
    data: CreateRecentPlayerDto & { userId: string },
  ): Promise<RecentPlayerDocument> {
    const recentPlayer = new this.recentPlayerModel(data);
    return await recentPlayer.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RecentPlayer>> {
    const query = this.recentPlayerModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Recent player do not found!', id);
      throw new NotFoundException('Recent player do not found!');
    }

    return findDoc;
  }

  async findAllRecentPlayers(
    userId: string,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RecentPlayer>[]> {
    const query = this.recentPlayerModel
      .find({
        $or: [{ userId }, { recentPlayerId: userId }],
      })
      .sort({ createdAt: -1 });

    if (!all) {
      query.limit(50);
    }

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  async findByRecentPlayerId(
    userId: string,
    recentPlayerId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RecentPlayer>> {
    const query = this.recentPlayerModel.findOne({
      $or: [
        { userId, recentPlayerId },
        { userId: recentPlayerId, recentPlayerId: userId },
      ],
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Recent player do not found!', { userId, recentPlayerId });
      throw new NotFoundException('Recent player do not found!');
    }

    return findDoc;
  }

  async update(
    id: string,
    data: UpdateRecentPlayerDto,
  ): Promise<RecentPlayerDocument | null> {
    const dotUpdate = toDotNotation(data);

    const updatedPlayer = await this.recentPlayerModel.findByIdAndUpdate(
      id,
      { $set: dotUpdate },
      {
        returnDocument: 'after',
      },
    );

    return updatedPlayer;
  }

  async delete(id: string): Promise<RecentPlayerDocument | null> {
    return await this.recentPlayerModel.findByIdAndDelete(id);
  }

  async deleteByUserId(userId: string) {
    return await this.recentPlayerModel.deleteMany({
      userId,
    });
  }
}
