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
  LeaderboardSortField,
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

  /** Insert one leaderboard row for a user and ranked game mode. */
  async create(data: CreateLeaderboardDto): Promise<LeaderboardDocument> {
    const leaderboard = new this.leaderboardModel({
      userId: data.userId,
      gameMode: data.gameMode,
      dailyRankXp: data.dailyRankXp ?? 0,
      weeklyRankXp: data.weeklyRankXp ?? 0,
      seasonRankXp: data.seasonRankXp ?? 0,
    });

    return await leaderboard.save();
  }

  /** Bulk insert board rows (signup creates DriftDual + Eliminate). */
  async createMany(data: CreateLeaderboardDto[]): Promise<void> {
    if (data.length === 0) {
      return;
    }

    await this.leaderboardModel.insertMany(
      data.map((dto) => ({
        userId: dto.userId,
        gameMode: dto.gameMode,
        dailyRankXp: dto.dailyRankXp ?? 0,
        weeklyRankXp: dto.weeklyRankXp ?? 0,
        seasonRankXp: dto.seasonRankXp ?? 0,
      })),
      { ordered: false },
    );
  }

  /** Lookup board document for user + game mode ObjectId. */
  async findByUserIdAndMode(
    userId: string,
    gameMode: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Leaderboard> | null> {
    const query = this.leaderboardModel.findOne({
      userId: this.toObjectIdOrThrow(userId, 'userId'),
      gameMode: this.toObjectIdOrThrow(gameMode, 'gameMode'),
    });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** All leaderboard docs owned by a user. */
  async findByUserIdAll(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Leaderboard>[]> {
    const query = this.leaderboardModel.find({
      userId: this.toObjectIdOrThrow(userId, 'userId'),
    });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Board row by Mongo id; throws when missing. */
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

  /** Partial update on a leaderboard document. */
  async update(
    id: string,
    data: UpdateLeaderboardDto,
  ): Promise<LeaderboardDocument | null> {
    data = removeUndefined<UpdateLeaderboardDto>(data);

    return await this.leaderboardModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });
  }

  /** Atomically apply RankXP delta to all three period counters (upsert if missing). */
  async incRankXpDelta(
    userId: string,
    gameMode: string,
    rankXpDelta: number,
  ): Promise<void> {
    await this.leaderboardModel.updateOne(
      {
        userId: this.toObjectIdOrThrow(userId, 'userId'),
        gameMode: this.toObjectIdOrThrow(gameMode, 'gameMode'),
      },
      {
        $inc: {
          dailyRankXp: rankXpDelta,
          weeklyRankXp: rankXpDelta,
          seasonRankXp: rankXpDelta,
        },
      },
      { upsert: true },
    );
  }

  /** Delete one board row by id. */
  async delete(id: string): Promise<LeaderboardDocument | null> {
    return await this.leaderboardModel.findByIdAndDelete(id);
  }

  /** Remove every board document for a user. */
  async deleteByUserId(userId: string) {
    return await this.leaderboardModel.deleteMany({
      userId: this.toObjectIdOrThrow(userId, 'userId'),
    });
  }

  /** Truncate entire leaderboard collection (seeding). */
  async deleteAll(): Promise<void> {
    await this.leaderboardModel.deleteMany({});
  }

  /** Ranked table with user profile, inventory cosmetics, and period score field. */
  async getLeaderboardWithUsers(
    mode: string,
    sortField: LeaderboardSortField,
    limit: number = 100,
    page: number = 1,
    userIds?: string[],
  ): Promise<{
    data: Partial<LeaderBaordResDoc>[];
    total: number;
  }> {
    const skip = (page - 1) * limit;
    const findQuery: Record<string, unknown> = {
      gameMode: this.toObjectIdOrThrow(mode, 'gameMode'),
    };

    if (userIds && userIds.length > 0) {
      findQuery.userId = {
        $in: userIds
          .filter((id) => isMongoId(id))
          .map((id) => new Types.ObjectId(id)),
      };
    }

    const result = await this.leaderboardModel.aggregate([
      { $match: findQuery },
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
          'user.accStatus': UserAccStatus.ACTIVE,
          'user.role': { $ne: UserRole.ADMIN },
        },
      },
      {
        $sort: {
          [sortField]: -1,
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
                      rating: `$rows.${sortField}`,
                    },
                  ],
                },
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
                rating: 1,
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
                dailyRankXp: 1,
                weeklyRankXp: 1,
                seasonRankXp: 1,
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

  /** Cron: zero dailyRankXp on all boards. */
  async resetDailyBoards(): Promise<void> {
    await this.leaderboardModel.updateMany(
      {},
      { $set: { dailyRankXp: 0 } },
    );
  }

  /** Cron: zero weeklyRankXp on all boards. */
  async resetWeeklyBoards(): Promise<void> {
    await this.leaderboardModel.updateMany(
      {},
      { $set: { weeklyRankXp: 0 } },
    );
  }

  /** Cron: zero seasonRankXp on all boards. */
  async resetSeasonBoards(): Promise<void> {
    await this.leaderboardModel.updateMany(
      {},
      { $set: { seasonRankXp: 0 } },
    );
  }

  /** 1-based rank for viewer within optional friend scope and active-user filter. */
  async getUserRank(
    userId: string,
    gameMode: string,
    sortField: LeaderboardSortField,
    scopedUserIds?: string[],
  ) {
    const boardQuery: Record<string, unknown> = {
      gameMode: this.toObjectIdOrThrow(gameMode, 'gameMode'),
      userId: this.toObjectIdOrThrow(userId, 'userId'),
    };

    const userDoc = await this.leaderboardModel
      .findOne(boardQuery)
      .select({
        userId: 1,
        dailyRankXp: 1,
        weeklyRankXp: 1,
        seasonRankXp: 1,
      })
      .lean();

    if (!userDoc) {
      console.log('Leaderboard do not found!', { userId, gameMode });
      throw new NotFoundException('Leaderboard do not found!');
    }

    const userScore = Number(userDoc[sortField] ?? 0);

    const higherMatch: Record<string, unknown> = {
      gameMode: this.toObjectIdOrThrow(gameMode, 'gameMode'),
      [sortField]: { $gt: userScore },
    };

    if (scopedUserIds && scopedUserIds.length > 0) {
      higherMatch.userId = {
        $in: scopedUserIds
          .filter((id) => isMongoId(id))
          .map((id) => new Types.ObjectId(id)),
      };
    }

    // Count only active non-admin players (same eligibility as table rows).
    const higher = await this.leaderboardModel.aggregate<{ count: number }>([
      { $match: higherMatch },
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
          'user.accStatus': UserAccStatus.ACTIVE,
          'user.role': { $ne: UserRole.ADMIN },
        },
      },
      { $count: 'count' },
    ]);

    return {
      rank: (higher[0]?.count ?? 0) + 1,
      userId: userDoc.userId,
      rating: userScore,
    };
  }

  /** Seeding helper: set all three period scores on a user/mode board. */
  async applySimulatedRankXp(params: {
    userId: string;
    gameMode: string;
    dailyRankXp: number;
    weeklyRankXp: number;
    seasonRankXp: number;
  }): Promise<void> {
    await this.leaderboardModel.updateOne(
      {
        userId: this.toObjectIdOrThrow(params.userId, 'userId'),
        gameMode: this.toObjectIdOrThrow(params.gameMode, 'gameMode'),
      },
      {
        $set: {
          dailyRankXp: params.dailyRankXp,
          weeklyRankXp: params.weeklyRankXp,
          seasonRankXp: params.seasonRankXp,
        },
      },
      { upsert: true },
    );
  }

  /** Validate Mongo id strings before aggregation $match stages. */
  private toObjectIdOrThrow(id: string, field: string): Types.ObjectId {
    if (!id || !isMongoId(id)) {
      throw new BadRequestException(
        `Invalid ${field}: must be a Mongo ObjectId`,
      );
    }
    return new Types.ObjectId(id);
  }
}
