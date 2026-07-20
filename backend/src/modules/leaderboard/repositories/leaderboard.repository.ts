import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import {
  CreateLeaderboardDto,
  UpdateLeaderboardDto,
} from '../dto/create-leaderboard.dto';
import {
  Leaderboard,
  LeaderboardDocument,
  LeaderboardPeriod,
} from '../schemas/leaderboard.schema';
import { LeaderboardListDoc } from '../types/leaderboard.type';

export interface LeaderboardSeed {
  userId: string | Types.ObjectId;
  gameMode?: string | Types.ObjectId | null;
  period: LeaderboardPeriod;
}

interface LeaderboardListResult {
  data: MongoEntity<Leaderboard>[];
  total: number;
}

@Injectable()
export class LeaderboardRepository {
  constructor(
    @InjectModel(Leaderboard.name)
    private readonly leaderboardModel: Model<LeaderboardDocument>,
  ) {}

  async create(data: CreateLeaderboardDto): Promise<LeaderboardDocument> {
    const leaderboard = new this.leaderboardModel({
      userId: data.userId,
      gameMode: data.gameMode ?? null,
      period: data.period,
      totalDriftScore: data.totalDriftScore ?? 0,
      totalXp: data.totalXp ?? 0,
      matchesPlayed: data.matchesPlayed ?? 0,
      wins: data.wins ?? 0,
    });

    leaderboard.leaderboardScore = leaderboard.totalDriftScore;

    return leaderboard.save();
  }

  async createMany(data: CreateLeaderboardDto[]): Promise<void> {
    if (data.length === 0) {
      return;
    }

    await this.leaderboardModel.insertMany(
      data.map((dto) => ({
        userId: dto.userId,
        gameMode: dto.gameMode ?? null,
        period: dto.period,
        totalDriftScore: dto.totalDriftScore ?? 0,
        totalXp: dto.totalXp ?? 0,
        matchesPlayed: dto.matchesPlayed ?? 0,
        wins: dto.wins ?? 0,
        leaderboardScore: dto.totalDriftScore ?? 0,
      })),
    );
  }

  async findByUserId(
    userId: string,
    period: LeaderboardPeriod,
    gameMode: string | null = null,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Leaderboard>> {
    const query = this.leaderboardModel.findOne({
      userId,
      gameMode,
      period,
    });

    if (projection) {
      query.select(projection);
    }

    const document = await query.lean();

    if (!document) {
      throwNotFoundException('Leaderboard document not found.', userId);
    }

    return document;
  }

  async findByUserIdAll(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Leaderboard>[]> {
    const query = this.leaderboardModel.find({ userId });

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Leaderboard>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid leaderboard document id!');
    }

    const query = this.leaderboardModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    const document = await query.lean();

    if (!document) {
      throwNotFoundException('Leaderboard document not found.', id);
    }

    return document;
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
    projection?: MongoProjection,
  ): Promise<LeaderboardListResult> {
    const query = this.leaderboardModel
      .find({})
      .sort({ totalDriftScore: -1, createdAt: -1 });

    if (!all) {
      query.limit(limit).skip(page * limit);
    }

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.leaderboardModel.countDocuments({}),
    ]);

    return { data, total };
  }

  async search(
    limit = 20,
    page = 0,
    text?: string,
    gameMode?: string,
    period?: LeaderboardPeriod,
    globalOnly?: boolean,
  ): Promise<{ data: LeaderboardListDoc[]; total: number }> {
    const skip = page * limit;

    const results = await this.leaderboardModel.aggregate([
      {
        $match: {
          ...(period !== undefined && { period }),
          ...(globalOnly === true && { gameMode: null }),
          ...(gameMode !== undefined &&
            isValidObjectId(gameMode) &&
            globalOnly !== true && {
              gameMode: new Types.ObjectId(gameMode),
            }),
          ...(text !== undefined &&
            isValidObjectId(text) && {
              $or: [
                { _id: new Types.ObjectId(text) },
                { userId: new Types.ObjectId(text) },
                ...(isValidObjectId(text) && !globalOnly
                  ? [{ gameMode: new Types.ObjectId(text) }]
                  : []),
              ],
            }),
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
                { 'user.firstName': { $regex: text, $options: 'i' } },
                { 'user.lastName': { $regex: text, $options: 'i' } },
              ],
            }),
        },
      },
      {
        $lookup: {
          from: 'gameModes',
          localField: 'gameMode',
          foreignField: '_id',
          as: 'gameModeDoc',
        },
      },
      {
        $unwind: {
          path: '$gameModeDoc',
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $sort: {
          totalDriftScore: -1,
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
                userId: 1,
                userName: {
                  $trim: {
                    input: {
                      $concat: [
                        { $ifNull: ['$user.firstName', ''] },
                        ' ',
                        { $ifNull: ['$user.lastName', ''] },
                      ],
                    },
                  },
                },
                gameMode: 1,
                gameModeName: '$gameModeDoc.name.en',
                period: 1,
                totalDriftScore: 1,
                totalXp: 1,
                matchesPlayed: 1,
                wins: 1,
                leaderboardScore: 1,
                createdAt: 1,
                updatedAt: 1,
              },
            },
            { $skip: skip },
            { $limit: limit },
          ],
          totalCount: [{ $count: 'count' }],
        },
      },
    ]);

    return {
      total: results[0]?.totalCount[0]?.count ?? 0,
      data: (results[0]?.data ?? []).map((row) => ({
        ...row,
        id: String(row.id),
        userId: String(row.userId),
        gameMode: row.gameMode ? String(row.gameMode) : null,
      })),
    };
  }

  async update(
    id: string,
    data: UpdateLeaderboardDto,
  ): Promise<LeaderboardDocument | null> {
    const payload = removeUndefined({
      ...data,
      ...(data.gameMode !== undefined && {
        gameMode: data.gameMode ?? null,
      }),
    });

    const current = await this.leaderboardModel.findById(id);

    if (!current) {
      throwNotFoundException('Leaderboard document not found.', id);
    }

    Object.assign(current, payload);
    current.leaderboardScore = current.totalDriftScore;

    return current.save();
  }

  async updateUserAllDocScore(
    userId: string,
    data: Pick<UpdateLeaderboardDto, 'gameMode' | 'totalDriftScore' | 'totalXp'>,
  ): Promise<void> {
    await this.leaderboardModel.updateMany(
      {
        userId,
        $or: [{ gameMode: null }, { gameMode: data.gameMode }],
      },
      {
        $inc: {
          totalDriftScore: data.totalDriftScore ?? 0,
          totalXp: data.totalXp ?? 0,
        },
      },
    );
  }

  async deleteById(id: string): Promise<MongoEntity<Leaderboard>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid leaderboard document id!');
    }

    const deleted = await this.leaderboardModel.findByIdAndDelete(id).lean();

    if (!deleted) {
      throwNotFoundException('Leaderboard document not found.', id);
    }

    return deleted;
  }

  async deleteByUserId(userId: string): Promise<number> {
    const result = await this.leaderboardModel.deleteMany({ userId });
    return result.deletedCount;
  }

  async getLeaderboard(
    mode: string | null,
    period: LeaderboardPeriod,
    limit = 5,
    page = 1,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Leaderboard>[]; total: number }> {
    const skip = (page - 1) * limit;
    const findQuery = {
      period,
      gameMode: mode ?? null,
    };

    const query = this.leaderboardModel
      .find(findQuery)
      .sort({ leaderboardScore: -1 })
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const [total, data] = await Promise.all([
      this.leaderboardModel.countDocuments(findQuery),
      query.lean(),
    ]);

    return { data, total };
  }

  async resetBoardsByPeriod(period: LeaderboardPeriod): Promise<void> {
    if (period === LeaderboardPeriod.ALL_TIME) {
      throw new BadRequestException('Invalid period!');
    }

    await this.leaderboardModel.updateMany(
      { period },
      {
        $set: {
          totalDriftScore: 0,
          totalXp: 0,
          matchesPlayed: 0,
          wins: 0,
          leaderboardScore: 0,
        },
      },
    );
  }

  async getUserRank(
    userId: string,
    gameMode: string | null = null,
    period: LeaderboardPeriod,
  ) {
    const boardQuery = {
      gameMode: gameMode !== null ? new Types.ObjectId(gameMode) : null,
      period,
    };

    const userDoc = await this.leaderboardModel
      .findOne({
        ...boardQuery,
        userId: new Types.ObjectId(userId),
      })
      .select({
        userId: 1,
        totalDriftScore: 1,
        totalXp: 1,
        matchesPlayed: 1,
        wins: 1,
        leaderboardScore: 1,
      })
      .lean();

    if (!userDoc) {
      throwNotFoundException('Leaderboard document not found.', userId);
    }

    const higherCount = await this.leaderboardModel.countDocuments({
      ...boardQuery,
      totalDriftScore: { $gt: userDoc.totalDriftScore ?? 0 },
    });

    return {
      rank: higherCount + 1,
      userId: userDoc.userId,
      totalDriftScore: userDoc.totalDriftScore,
      totalXp: userDoc.totalXp,
      matchesPlayed: userDoc.matchesPlayed,
      wins: userDoc.wins,
      leaderboardScore: userDoc.leaderboardScore,
    };
  }

  async seedBatch(
    records: LeaderboardSeed[],
    batchSize = 1000,
  ): Promise<number> {
    if (!Number.isInteger(batchSize) || batchSize < 1) {
      throw new InternalServerErrorException(
        'Seed batch size must be positive.',
      );
    }

    let upserted = 0;

    for (let offset = 0; offset < records.length; offset += batchSize) {
      const batch = records.slice(offset, offset + batchSize);
      const result = await this.leaderboardModel.bulkWrite(
        batch.map(({ userId, gameMode, period }) => {
          const normalizedUserId = new Types.ObjectId(userId);
          const normalizedGameMode =
            gameMode === undefined || gameMode === null
              ? null
              : new Types.ObjectId(gameMode);

          return {
            updateOne: {
              filter: {
                userId: normalizedUserId,
                gameMode: normalizedGameMode,
                period,
              },
              update: {
                $setOnInsert: {
                  userId: normalizedUserId,
                  gameMode: normalizedGameMode,
                  period,
                  totalDriftScore: 0,
                  totalXp: 0,
                  matchesPlayed: 0,
                  wins: 0,
                  leaderboardScore: 0,
                },
              },
              upsert: true,
            },
          };
        }),
        { ordered: false },
      );
      upserted += result.upsertedCount;
    }

    return upserted;
  }
}
