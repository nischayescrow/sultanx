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

    // console.log('updatedLeaderboardDoc: ', updatedLeaderboardDoc);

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

    const totalDocs = await this.leaderboardModel.countDocuments(findQuery);

    const query = this.leaderboardModel
      .find(findQuery)
      .sort({ totalDriftScore: -1 })
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const findDocs = await query.lean();

    return {
      data: findDocs,
      total: totalDocs,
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
    const pipeline = [
      {
        $match: {
          gameMode: gameMode !== null ? new Types.ObjectId(gameMode) : null,
          period,
        } as any,
      },
      {
        $sort: { leaderboardScore: -1 } as any,
      },
      {
        $setWindowFields: {
          sortBy: { leaderboardScore: -1 },
          output: {
            rank: { $documentNumber: {} },
          },
        } as any,
      },
      {
        $match: {
          userId: new Types.ObjectId(userId),
        } as any,
      },
      {
        $project: {
          _id: 0,
          rank: 1,
          userId: 1,
          totalDriftScore: 1,
          totalXp: 1,
          matchesPlayed: 1,
          wins: 1,
          leaderboardScore: 1,
        },
      },
    ];

    const result = await this.leaderboardModel.aggregate(pipeline);

    // console.log('result: ', result);

    return result[0];
  }
}
