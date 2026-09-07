import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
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
    limit: number = 5,
    page: number = 1,
  ): Promise<{
    data: Partial<LeaderBaordResDoc>[];
    total: number;
  }> {
    const skip = (page - 1) * limit;
    const findQuery = {
      period,
      gameMode: mode !== null ? new Types.ObjectId(mode) : null,
    };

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
      console.log('Leaderboard do not found!', { userId, gameMode, period });
      throw new NotFoundException('Leaderboard do not found!');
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
}
