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
  CreateLeaderboardDto,
  UpdateLeaderboardDto,
} from '../dto/create-leaderboard.dto';
import {
  Leaderboard,
  LeaderboardDocument,
  LeaderboardPeriod,
  LEADERBOARD_PERIOD_SORT_FIELD,
} from '../schemas/leaderboard.schema';
import { LeaderboardListDoc } from '../types/leaderboard.type';

export interface LeaderboardSeed {
  userId: string | Types.ObjectId;
  gameMode: string | Types.ObjectId;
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
      gameMode: data.gameMode,
      dailyRankXp: data.dailyRankXp ?? 0,
      weeklyRankXp: data.weeklyRankXp ?? 0,
      seasonRankXp: data.seasonRankXp ?? 0,
    });

    return leaderboard.save();
  }

  async findByUserAndMode(
    userId: string,
    gameMode: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Leaderboard> | null> {
    const query = this.leaderboardModel.findOne({ userId, gameMode });

    if (projection) {
      query.select(projection);
    }

    return query.lean();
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
      .sort({ seasonRankXp: -1, createdAt: -1 });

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
  ): Promise<{ data: LeaderboardListDoc[]; total: number }> {
    const skip = page * limit;

    const results = await this.leaderboardModel.aggregate([
      {
        $match: {
          ...(gameMode !== undefined &&
            isValidObjectId(gameMode) && {
              gameMode: new Types.ObjectId(gameMode),
            }),
          ...(text !== undefined &&
            isValidObjectId(text) && {
              $or: [
                { _id: new Types.ObjectId(text) },
                { userId: new Types.ObjectId(text) },
                { gameMode: new Types.ObjectId(text) },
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
      { $unwind: '$user' },
      {
        $match: {
          ...(text !== undefined &&
            !isValidObjectId(text) && {
              $or: [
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
      { $sort: { seasonRankXp: -1, createdAt: -1 } },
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
                dailyRankXp: 1,
                weeklyRankXp: 1,
                seasonRankXp: 1,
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
        gameMode: String(row.gameMode),
      })),
    };
  }

  async update(
    id: string,
    data: UpdateLeaderboardDto,
  ): Promise<LeaderboardDocument | null> {
    const payload = removeUndefined({ ...data });
    const current = await this.leaderboardModel.findById(id);

    if (!current) {
      throwNotFoundException('Leaderboard document not found.', id);
    }

    Object.assign(current, payload);
    return current.save();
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
  ): Promise<{ data: MongoEntity<Leaderboard>[]; total: number }> {
    const skip = (page - 1) * limit;
    const sortField = LEADERBOARD_PERIOD_SORT_FIELD[period];
    const findQuery = mode ? { gameMode: mode } : {};

    const query = this.leaderboardModel
      .find(findQuery)
      .sort({ [sortField]: -1 })
      .limit(limit)
      .skip(skip);

    const [total, data] = await Promise.all([
      this.leaderboardModel.countDocuments(findQuery),
      query.lean(),
    ]);

    return { data, total };
  }

  async resetBoardsByPeriod(period: LeaderboardPeriod): Promise<void> {
    const sortField = LEADERBOARD_PERIOD_SORT_FIELD[period];
    await this.leaderboardModel.updateMany({}, { $set: { [sortField]: 0 } });
  }

  async getUserRank(
    userId: string,
    gameMode: string | null,
    period: LeaderboardPeriod,
  ) {
    const sortField = LEADERBOARD_PERIOD_SORT_FIELD[period];
    const boardQuery = gameMode
      ? { gameMode: new Types.ObjectId(gameMode) }
      : {};

    const userDoc = await this.leaderboardModel
      .findOne({
        ...boardQuery,
        userId: new Types.ObjectId(userId),
      })
      .lean();

    if (!userDoc) {
      throwNotFoundException('Leaderboard document not found.', userId);
    }

    const score = userDoc[sortField] ?? 0;
    const higherCount = await this.leaderboardModel.countDocuments({
      ...boardQuery,
      [sortField]: { $gt: score },
    });

    return {
      rank: higherCount + 1,
      userId: userDoc.userId,
      dailyRankXp: userDoc.dailyRankXp,
      weeklyRankXp: userDoc.weeklyRankXp,
      seasonRankXp: userDoc.seasonRankXp,
      rankXp: score,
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
        batch.map(({ userId, gameMode }) => {
          const normalizedUserId = new Types.ObjectId(userId);
          const normalizedGameMode = new Types.ObjectId(gameMode);

          return {
            updateOne: {
              filter: {
                userId: normalizedUserId,
                gameMode: normalizedGameMode,
              },
              update: {
                $setOnInsert: {
                  userId: normalizedUserId,
                  gameMode: normalizedGameMode,
                  dailyRankXp: 0,
                  weeklyRankXp: 0,
                  seasonRankXp: 0,
                  eligible: true,
                  prevGlobalDailyPosition: 0,
                  prevFriendsDailyPosition: 0,
                  prevGlobalWeeklyPosition: 0,
                  prevFriendsWeeklyPosition: 0,
                  prevGlobalSeasonPosition: 0,
                  prevFriendsSeasonPosition: 0,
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

  async setEligibleByUserId(userId: string, eligible: boolean): Promise<void> {
    await this.leaderboardModel.updateMany(
      { userId: new Types.ObjectId(userId) },
      { $set: { eligible } },
    );
  }

  async deleteByGameMode(gameModeId: string): Promise<number> {
    const result = await this.leaderboardModel.deleteMany({
      gameMode: new Types.ObjectId(gameModeId),
    });
    return result.deletedCount;
  }
}
