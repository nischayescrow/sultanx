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

  /** Persist a directed recent-player relationship. */
  async create(
    data: CreateRecentPlayerDto & { userId: string },
  ): Promise<RecentPlayerDocument> {
    const recentPlayer = new this.recentPlayerModel(data);
    return await recentPlayer.save();
  }

  /** Load recent-player doc by id; throws when missing. */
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

  /** Rows where user is owner or counterparty, newest first (cap 50 unless all). */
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

  /** Find relationship regardless of which side stored the edge. */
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

  /** Apply partial update with dot-notation flattening. */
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

  /** Hard-delete one recent-player document. */
  async delete(id: string): Promise<RecentPlayerDocument | null> {
    return await this.recentPlayerModel.findByIdAndDelete(id);
  }

  /** Delete rows where userId matches (legacy bulk helper). */
  async deleteByUserId(userId: string) {
    return await this.recentPlayerModel.deleteMany({
      userId,
    });
  }
}
