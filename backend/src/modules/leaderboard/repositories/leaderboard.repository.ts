import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { isMongoId } from 'class-validator';
import {
  Leaderboard,
  LeaderboardDocument,
  LeaderboardPeriod,
} from '../schemas/leaderboard.schema';
import {
  CreateLeaderboardDto,
  UpdateLeaderboardDto,
} from '../dto/create-leaderboard.dto';
import { LeaderBaordResDoc } from '../types/leaderboard.type';
import { UserAccStatus, UserRole } from '@/modules/user/schemas/user.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';

@Injectable()
export class LeaderboardRepository {
  constructor(
    @InjectModel(Leaderboard.name)
    private leaderboardModel: Model<LeaderboardDocument>,
  ) {}

  async create(data: CreateLeaderboardDto): Promise<LeaderboardDocument> {
    const leaderboard = new this.leaderboardModel(data);

    leaderboard.leaderboardScore = leaderboard.totalDriftScore;

    return await leaderboard.save();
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
    const findQuery = {
      userId,
      gameMode,
      period,
    };

    const query = this.leaderboardModel.findOne(findQuery);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Leaderboard do not found!', { userId, gameMode, period });
      throw new NotFoundException('Leaderboard do not found!');
    }

    return findDoc;
  }

  async findByUserIdAll(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Leaderboard>[]> {
    const query = this.leaderboardModel.find({ userId });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Leaderboard>> {
    const query = this.leaderboardModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Leaderboard do not found!', id);
      throw new NotFoundException('Leaderboard do not found!');
    }

    return findDoc;
  }

  async update(
    id: string,
    data: UpdateLeaderboardDto,
  ): Promise<LeaderboardDocument | null> {
    data = removeUndefined<UpdateLeaderboardDto>(data);

    const updatedLeaderboardDoc = await this.leaderboardModel.findByIdAndUpdate(
      id,
      data,
      { returnDocument: 'after' },
    );

    return updatedLeaderboardDoc;
  }

  async updateUserAllDocScore(userId: string, data: UpdateLeaderboardDto) {
    await this.leaderboardModel.updateMany(
      {
        userId,
        $or: [
          {
            gameMode: null,
          },
          {
            gameMode: data.gameMode,
          },
        ],
      },
      {
        $inc: {
          totalDriftScore: data.totalDriftScore,
          totalXp: data.totalXp,
        },
      },
    );
  }

  async delete(id: string): Promise<LeaderboardDocument | null> {
    return await this.leaderboardModel.findByIdAndDelete(id);
  }

  async deleteByUserId(userId: string) {
    return await this.leaderboardModel.deleteMany({
      userId,
    });
  }

  async getLeaderboard(
    mode: string | null,
    period: LeaderboardPeriod,
    limit: number = 5,
    page: number = 1,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Leaderboard>[]; total: number }> {
    const skip = (page - 1) * limit;

    const findQuery = {
      period,
      gameMode: mode ?? null,
    };

    const query = this.leaderboardModel
      .find(findQuery)
      .sort({ totalDriftScore: -1 })
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const [totalDocs, findDocs] = await Promise.all([
      this.leaderboardModel.countDocuments(findQuery),
      query.lean(),
    ]);

    return { data: findDocs, total: totalDocs };
  }

  async getLeaderboardWithUsers(
    mode: string | null,
    period: LeaderboardPeriod,
    limit: number = 100,
    page: number = 1,
    userIds?: string[],
  ): Promise<{
    data: Partial<LeaderBaordResDoc>[];
    total: number;
  }> {
    const skip = (page - 1) * limit;
    const findQuery: Record<string, unknown> = {
      period,
      gameMode: mode !== null ? this.toObjectIdOrThrow(mode, 'gameMode') : null,
    };

    if (userIds && userIds.length > 0) {
      findQuery.userId = {
        $in: userIds
          .filter((id) => isMongoId(id))
          .map((id) => new Types.ObjectId(id)),
      };
    }

    const result = await this.leaderboardModel.aggregate([
      {
        $match: findQuery,
      },
      {
        $sort: {
          totalDriftScore: -1,
          _id: 1,
        },
      },
      {
        $facet: {
          data: [
            { $skip: skip },
            { $limit: limit },
            {
              $group: {
                _id: null,
                rows: { $push: '$$ROOT' },
              },
            },
            {
              $unwind: {
                path: '$rows',
                includeArrayIndex: 'pageIndex',
              },
            },
            {
              $replaceRoot: {
                newRoot: {
                  $mergeObjects: [
                    '$rows',
                    {
                      rank: {
                        $add: [skip, '$pageIndex', 1],
                      },
                    },
                  ],
                },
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
                'user.accStatus': UserAccStatus.ACTIVE,
                'user.role': { $ne: UserRole.ADMIN },
              },
            },
            {
              $lookup: {
                from: 'player-inventory',
                localField: 'userId',
                foreignField: 'userId',
                as: 'inventory',
              },
            },
            {
              $unwind: {
                path: '$inventory',
                preserveNullAndEmptyArrays: true,
              },
            },
            {
              $project: {
                _id: 0,
                id: { $toString: '$_id' },
                rank: 1,
                user_id: '$user.playerId',
                first_name: '$user.firstName',
                last_name: '$user.lastName',
                picture: '$user.picture',
                avatar_id: { $ifNull: ['$inventory.eqpAvatar', 0] },
                equipped_avatarFrame: {
                  $ifNull: ['$inventory.eqpAvatarFrame', 0],
                },
                equipped_nameFrame: {
                  $ifNull: ['$inventory.eqpNameFrame', 0],
                },
                status: { $ifNull: ['$user.liveStatus', 0] },
                totalDriftScore: 1,
                totalXp: 1,
                matchesPlayed: 1,
                wins: 1,
                leaderboardScore: 1,
              },
            },
          ],
          totalCount: [{ $count: 'count' }],
        },
      },
    ]);

    return {
      data: result[0]?.data ?? [],
      total: result[0]?.totalCount?.[0]?.count ?? 0,
    };
  }

  async resetBoardsByPeriod(period: LeaderboardPeriod) {
    if (period === LeaderboardPeriod.ALL_TIME) {
      throw new BadRequestException('Invalid Period!');
    }

    await this.leaderboardModel.updateMany(
      {
        period,
      },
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
    scopedUserIds?: string[],
  ) {
    const boardQuery: Record<string, unknown> = {
      gameMode:
        gameMode !== null ? this.toObjectIdOrThrow(gameMode, 'gameMode') : null,
      period,
    };

    const scopeFilter =
      scopedUserIds && scopedUserIds.length > 0
        ? {
            userId: {
              $in: scopedUserIds
                .filter((id) => isMongoId(id))
                .map((id) => new Types.ObjectId(id)),
            },
          }
        : {};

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
      console.log('Leaderboard do not found!', { userId, gameMode, period });
      throw new NotFoundException('Leaderboard do not found!');
    }

    const higherCount = await this.leaderboardModel.countDocuments({
      ...boardQuery,
      ...scopeFilter,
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

  /**
   * Demo/seed helper: set period-specific match scores for a user across boards.
   * Does not change other periods for the same user.
   */
  async applySimulatedMatchScore(params: {
    userId: string;
    period: LeaderboardPeriod;
    gameMode?: string | null;
    totalDriftScore: number;
    totalXp?: number;
    matchesPlayed?: number;
  }): Promise<void> {
    const {
      userId,
      period,
      gameMode = null,
      totalDriftScore,
      totalXp = 0,
      matchesPlayed = 1,
    } = params;

    await this.leaderboardModel.updateMany(
      {
        userId,
        period,
        gameMode:
          gameMode !== null && gameMode !== undefined
            ? this.toObjectIdOrThrow(gameMode, 'gameMode')
            : null,
      },
      {
        $set: {
          totalDriftScore,
          leaderboardScore: totalDriftScore,
          totalXp,
          matchesPlayed,
        },
      },
    );
  }

  /**
   * Rewrites every board row with a deterministic period-specific score so
   * ranks/ratings differ across ALL_TIME / DAILY / WEEKLY / MONTHLY.
   */
  async applyPeriodRankDivergence(): Promise<void> {
    const docs = await this.leaderboardModel
      .find({})
      .select({ _id: 1, userId: 1, period: 1, gameMode: 1 })
      .lean();

    if (docs.length === 0) {
      return;
    }

    const ops = docs.map((doc) => {
      const userHex = String(doc.userId);
      const hash = Number.parseInt(userHex.slice(-6), 16) || 1;
      const period = Number(doc.period) || 0;
      const modeSalt = doc.gameMode
        ? (Number.parseInt(String(doc.gameMode).slice(-4), 16) || 0) % 50
        : 0;

      // Deterministic, non-accumulating score — safe to re-run seed.
      const totalDriftScore = Math.max(
        0,
        (hash % 9000) +
          period * ((hash % 97) * 40) +
          ((hash * (period + 1)) % 11) * 170 +
          modeSalt * 25 -
          period * (hash % 19) * 15,
      );

      return {
        updateOne: {
          filter: { _id: doc._id },
          update: {
            $set: {
              totalDriftScore,
              leaderboardScore: totalDriftScore,
              totalXp: Math.floor(totalDriftScore / 10),
              matchesPlayed: period + 1 + (hash % 3),
            },
          },
        },
      };
    });

    const chunkSize = 500;
    for (let i = 0; i < ops.length; i += chunkSize) {
      await this.leaderboardModel.bulkWrite(ops.slice(i, i + chunkSize), {
        ordered: false,
      });
    }
  }

  private toObjectIdOrThrow(id: string, field: string): Types.ObjectId {
    if (!id || !isMongoId(id)) {
      throw new BadRequestException(
        `Invalid ${field}: must be a Mongo ObjectId`,
      );
    }
    return new Types.ObjectId(id);
  }
}
