import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  MatchHistory,
  MatchHistoryDocument,
  MatchStatus,
} from '../schemas/match-history.schema';
import { CreateMatchHistoryDto } from '../dto/create-match-history.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { MatchHistoryPayload } from '../types/match-history.types';

@Injectable()
export class MatchHistoryRepository {
  constructor(
    @InjectModel(MatchHistory.name)
    private matchHistoryModel: Model<MatchHistoryDocument>,
  ) {}

  async create(
    data: Partial<MatchHistoryPayload>,
  ): Promise<MatchHistoryDocument> {
    const match = new this.matchHistoryModel(data);
    return await match.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchHistory> | null> {
    const query = this.matchHistoryModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  async findByRoomId(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchHistory> | null> {
    const query = this.matchHistoryModel.findOne({
      roomId: id,
      status: MatchStatus.OPEN,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  async findAll(
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchHistory>[]> {
    const query = this.matchHistoryModel.find({});

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  async update(
    id: string,
    data: Partial<MatchHistoryDocument>,
  ): Promise<MatchHistoryDocument> {
    const updatedMatchHistory = await this.matchHistoryModel.findByIdAndUpdate(
      id,
      data,
      { returnDocument: 'after' },
    );

    if (!updatedMatchHistory) {
      throw new InternalServerErrorException(
        'Error occured while updating match history!',
      );
    }

    // console.log('updatedMatchHistory: ', updatedMatchHistory);

    return updatedMatchHistory;
  }

  async delete(id: string): Promise<MatchHistoryDocument | null> {
    const deleted = await this.matchHistoryModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting match history!',
      );
    }

    return deleted;
  }
}
