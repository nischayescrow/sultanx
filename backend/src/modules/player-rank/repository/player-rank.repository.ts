import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { PlayerRank, PlayerRankDocument } from '../schemas/player-rank.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class PlayerRankRepository {
  constructor(
    @InjectModel(PlayerRank.name)
    private plRankModel: Model<PlayerRankDocument>,
  ) {}

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerRank>> {
    const query = this.plRankModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Rank do not found!', id);
      throw new NotFoundException('Rank do not found!');
    }

    return findDoc;
  }

  /** Queries records by By Rank No. */
  async findByRankNo(
    rank: number,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerRank>> {
    const query = this.plRankModel.findOne({ rank });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Rank do not found!', rank);
      throw new NotFoundException('Rank do not found!');
    }

    return findDoc;
  }

  /** Paginated or full list with optional Redis cache. */
  async findAll(
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerRank>[]> {
    const query = this.plRankModel.find();

    if (projection) {
      query.select(projection);
    }

    const findDocs = await query.lean();

    return findDocs;
  }
}
