import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { escapeRegex, removeUndefined } from '@/utils/helperFunctions';
import {
  MatchHistory,
  MatchHistoryDocument,
  MatchStatus,
} from '../schemas/match-history.schema';
import {
  MatchHistoryPayload,
  MatchHistoryUpdatePayload,
} from '../types/match-history.types';

interface MatchHistoryListResult {
  data: MongoEntity<MatchHistory>[];
  total: number;
}

@Injectable()
export class MatchHistoryRepository {
  constructor(
    @InjectModel(MatchHistory.name)
    private readonly matchHistoryModel: Model<MatchHistoryDocument>,
  ) {}

  async create(
    data: Partial<MatchHistoryPayload>,
  ): Promise<MatchHistoryDocument> {
    const match = new this.matchHistoryModel(data);
    return match.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchHistory>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid match id!');
    }

    const query = this.matchHistoryModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    const match = await query.lean();

    if (!match) {
      throwNotFoundException('Match not found!', id);
    }

    return match;
  }

  async findByRoomId(
    roomId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchHistory> | null> {
    const query = this.matchHistoryModel.findOne({
      roomId,
      status: MatchStatus.CREATED,
    });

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
  ): Promise<MatchHistoryListResult> {
    const query = this.matchHistoryModel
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
      this.matchHistoryModel.countDocuments({}),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<MatchHistoryListResult> {
    const searchQuery = isValidObjectId(text)
      ? {
          $or: [
            { _id: new Types.ObjectId(text) },
            { gameMode: new Types.ObjectId(text) },
          ],
        }
      : { roomId: { $regex: escapeRegex(text), $options: 'i' } };

    const query = this.matchHistoryModel
      .find(searchQuery)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .skip(page * limit);

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.matchHistoryModel.countDocuments(searchQuery),
    ]);

    return { data, total };
  }

  async update(
    id: string,
    data: MatchHistoryUpdatePayload,
  ): Promise<MatchHistoryDocument> {
    const updatedMatchHistory = await this.matchHistoryModel.findByIdAndUpdate(
      id,
      removeUndefined(data),
      { returnDocument: 'after' },
    );

    if (!updatedMatchHistory) {
      throw new InternalServerErrorException(
        'Error occured while updating match history!',
      );
    }

    return updatedMatchHistory;
  }

  async deleteById(id: string): Promise<MatchHistoryDocument> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid match id!');
    }

    const deleted = await this.matchHistoryModel.findByIdAndDelete(id);

    if (!deleted) {
      throwNotFoundException('Match not found!', id);
    }

    return deleted;
  }

  async existsByGameMode(gameModeId: string): Promise<boolean> {
    return !!(await this.matchHistoryModel.exists({
      gameMode: new Types.ObjectId(gameModeId),
    }));
  }
}
