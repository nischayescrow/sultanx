import { BadRequestException, Injectable } from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { escapeRegex, removeUndefined } from '@/utils/helperFunctions';
import {
  MatchPlayerData,
  MatchPlayerDataDocument,
} from '../schemas/match-players-data.schema';
import {
  CustomRoomSearchDoc,
  CustomRoomSearchParams,
  MatchPlayerDataPayload,
} from '../types/match-player-data.types';

interface MatchPlayerDataListResult {
  data: MongoEntity<MatchPlayerData>[];
  total: number;
}

interface CustomRoomSearchListResult {
  data: CustomRoomSearchDoc[];
  total: number;
}

@Injectable()
export class MatchPlayerDataRepository {
  constructor(
    @InjectModel(MatchPlayerData.name)
    private readonly matchPlayerDataModel: Model<MatchPlayerDataDocument>,
  ) {}

  async create(data: MatchPlayerDataPayload): Promise<MatchPlayerDataDocument> {
    return new this.matchPlayerDataModel(data).save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid match player data id!');
    }

    const query = this.matchPlayerDataModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    const playerData = await query.lean();

    if (!playerData) {
      throwNotFoundException('Match player data not found!', id);
    }

    return playerData;
  }

  async findByUserIdAll(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    const query = this.matchPlayerDataModel.find({ userId });
    if (projection) {
      query.select(projection);
    }
    return query.lean();
  }

  async findAll(
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<MatchPlayerDataListResult> {
    const query = this.matchPlayerDataModel
      .find({})
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .skip(page * limit);

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.matchPlayerDataModel.countDocuments({}),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<MatchPlayerDataListResult> {
    const or: Record<string, unknown>[] = [];

    if (isValidObjectId(text)) {
      or.push(
        { _id: new Types.ObjectId(text) },
        { userId: new Types.ObjectId(text) },
        { matchId: new Types.ObjectId(text) },
      );
    }

    const numericText = Number(text);
    if (Number.isInteger(numericText)) {
      or.push(
        { position: numericText },
        { roomType: numericText },
        { dnfReason: numericText },
      );
    }

    if (or.length === 0) {
      return { data: [], total: 0 };
    }

    const searchQuery = { $or: or };
    const query = this.matchPlayerDataModel
      .find(searchQuery)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .skip(page * limit);

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.matchPlayerDataModel.countDocuments(searchQuery),
    ]);

    return { data, total };
  }

  async update(
    id: string,
    data: Partial<MatchPlayerDataPayload>,
  ): Promise<MongoEntity<MatchPlayerData>> {
    const playerData = await this.matchPlayerDataModel
      .findByIdAndUpdate(
        id,
        { $set: removeUndefined(data) },
        {
          returnDocument: 'after',
        },
      )
      .lean();

    if (!playerData) {
      throwNotFoundException('Match player data not found!', id);
    }

    return playerData;
  }

  async deleteById(id: string): Promise<MongoEntity<MatchPlayerData>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid match player data id!');
    }

    const playerData = await this.matchPlayerDataModel
      .findByIdAndDelete(id)
      .lean();

    if (!playerData) {
      throwNotFoundException('Match player data not found!', id);
    }

    return playerData;
  }

  /** Newest first: what a player sees as their recent matches. */
  findRecentByUserId(userId: string, limit: number) {
    return this.matchPlayerDataModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ createdAt: -1 })
      .limit(limit)
      .select({
        matchId: 1,
        roomType: 1,
        isPrivateRoom: 1,
        position: 1,
        xp: 1,
        coins: 1,
        rankXP: 1,
        driftScore: 1,
        topSpeed: 1,
        settled: 1,
        createdAt: 1,
      })
      .lean();
  }

  async deleteByUserId(userId: string): Promise<number> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const result = await this.matchPlayerDataModel.deleteMany({ userId });
    return result.deletedCount;
  }

  async searchCustomRooms(
    params: CustomRoomSearchParams,
  ): Promise<CustomRoomSearchListResult> {
    const {
      limit = 20,
      page = 0,
      text,
      gameMode,
      status,
      roomType,
      isPrivateRoom,
      finished,
      startDate,
    } = params;

    let endDate = params.endDate;
    if (endDate) {
      const date = new Date(endDate);
      date.setHours(23, 59, 59, 999);
      endDate = date;
    }

    const skip = page * limit;

    const results = await this.matchPlayerDataModel.aggregate([
      {
        $match: {
          ...(text !== undefined &&
            isValidObjectId(text) && {
              $or: [
                { userId: new Types.ObjectId(text) },
                { matchId: new Types.ObjectId(text) },
              ],
            }),
          ...(roomType !== undefined && {
            roomType,
          }),
          ...(finished !== undefined && {
            settled: finished,
          }),
          ...(isPrivateRoom !== undefined && {
            isPrivateRoom,
          }),
        },
      },
      {
        $lookup: {
          from: 'match-history',
          localField: 'matchId',
          foreignField: '_id',
          as: 'mt',
        },
      },
      {
        $unwind: '$mt',
      },
      {
        $match: {
          ...(status !== undefined && {
            'mt.status': status,
          }),
          ...(gameMode !== undefined &&
            isValidObjectId(gameMode) && {
              'mt.gameMode': new Types.ObjectId(gameMode),
            }),
          ...(startDate || endDate
            ? {
                'mt.startedAt': {
                  ...(startDate && { $gte: new Date(startDate) }),
                  ...(endDate && {
                    $lte: new Date(
                      new Date(endDate).setUTCHours(23, 59, 59, 999),
                    ),
                  }),
                },
              }
            : {}),
        },
      },
      {
        $lookup: {
          from: 'users',
          localField: 'userId',
          foreignField: '_id',
          as: 'user',
        },
      },
      {
        $unwind: '$user',
      },
      {
        $match: {
          ...(text !== undefined &&
            !isValidObjectId(text) && {
              $or: [
                { 'mt.roomId': { $regex: escapeRegex(text), $options: 'i' } },
                {
                  'user.firstName': {
                    $regex: escapeRegex(text),
                    $options: 'i',
                  },
                },
                {
                  'user.lastName': { $regex: escapeRegex(text), $options: 'i' },
                },
              ],
            }),
        },
      },
      {
        $lookup: {
          from: 'gameModes',
          localField: 'mt.gameMode',
          foreignField: '_id',
          as: 'gameMode',
        },
      },
      {
        $unwind: {
          path: '$gameMode',
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $sort: {
          createdAt: -1,
        },
      },
      {
        $facet: {
          data: [
            {
              $project: {
                _id: 0,
                id: '$_id',
                roomId: '$mt.roomId',
                gameModeName: '$gameMode.name.en',
                roomStatus: '$mt.status',
                startedAt: '$mt.startedAt',
                endedAt: '$mt.endedAt',
                roomType: 1,
                isPrivateRoom: 1,
                userId: 1,
                firstName: '$user.firstName',
                lastName: '$user.lastName',
                matchId: 1,
                position: 1,
                stayTop2: 1,
                photoSnaps: 1,
                microChlWon: 1,
                finishTimeSec: 1,
                dnfReason: 1,
                xp: 1,
                coins: 1,
                driftScore: 1,
                topSpeed: 1,
                longestDriftTime: 1,
                highestSingleDriftScore: 1,
                reachedFinal3: 1,
                settled: 1,
                settledAt: 1,
                createdAt: 1,
              },
            },
            {
              $skip: skip,
            },
            { $limit: limit },
          ],
          totalCount: [{ $count: 'count' }],
        },
      },
    ]);

    return {
      total: results[0].totalCount[0]?.count ?? 0,
      data: results[0].data,
    };
  }
}
