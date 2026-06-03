import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import {
  Leaderboard,
  LeaderboardDocument,
  LeaderboardPeriod,
} from '../schemas/leaderboard.schema';
import { CreateLeaderboardDto } from '../dto/create-leaderboard.dto';
import { UpdateLeaderboardDto } from '../dto/update-leaderboard.dto';

@Injectable()
export class LeaderboardRepository {
  constructor(
    @InjectModel(Leaderboard.name)
    private leaderboardModel: Model<LeaderboardDocument>,
  ) {}

  async create(data: CreateLeaderboardDto): Promise<LeaderboardDocument> {
    const leaderboard = new this.leaderboardModel(data);

    // leaderboard.leaderboardScore =
    //   leaderboard.totalDriftScore * 1.0 +
    //   leaderboard.wins * 800 +
    //   leaderboard.totalXp * 0.3 +
    //   leaderboard.matchesPlayed * 10;

    leaderboard.leaderboardScore = leaderboard.totalDriftScore;

    return await leaderboard.save();
  }

  async findByUserId(
    user_id: string,
    period: LeaderboardPeriod,
    game_mode: string | null = null,
  ): Promise<LeaderboardDocument | null> {
    const findQuery = {
      user_id,
      game_mode: game_mode,
      period,
    };

    const findLeaderboard = await this.leaderboardModel.findOne(findQuery);

    return findLeaderboard;
  }

  async findByUserIdAll(user_id: string): Promise<LeaderboardDocument[]> {
    const findQuery = {
      user_id,
    };

    const findLeaderboards = await this.leaderboardModel.find(findQuery);

    return findLeaderboards;
  }

  async findById(id: string): Promise<LeaderboardDocument | null> {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid Leaderboard document id!');
    }

    const findLeaderboard = await this.leaderboardModel.findOne({ _id: id });

    if (!findLeaderboard) {
      throw new NotFoundException('Leaderboard document do not found!');
    }

    return findLeaderboard;
  }

  async update(
    id: string,
    data: UpdateLeaderboardDto,
  ): Promise<LeaderboardDocument | null> {
    for (let key of Object.keys(data)) {
      if (data[key] === undefined) {
        delete data[key];
      }
    }

    let findLeaderboardDoc = (await this.findById(id)) as LeaderboardDocument;

    findLeaderboardDoc = Object.assign(findLeaderboardDoc, data);

    // console.log('updatedData: ', findLeaderboardDoc);

    // const newScore =
    //   findLeaderboardDoc.totalDriftScore * 1.0 +
    //   findLeaderboardDoc.wins * 800 +
    //   findLeaderboardDoc.totalXp * 0.3 +
    //   findLeaderboardDoc.matchesPlayed * 10;

    const newScore = findLeaderboardDoc.totalDriftScore;

    // console.log('New score: ', newScore);

    const updatedLeaderboardDoc = await this.leaderboardModel.findByIdAndUpdate(
      id,
      {
        leaderboardScore: newScore,
        ...data,
      },
      { returnDocument: 'after' },
    );

    // console.log('updatedLeaderboardDoc: ', updatedLeaderboardDoc);

    return updatedLeaderboardDoc;
  }

  async delete(id: string): Promise<LeaderboardDocument | null> {
    return await this.leaderboardModel.findByIdAndDelete(id);
  }

  async getLeaderboard(
    mode: string | null,
    period: LeaderboardPeriod,
    limit: number = 5,
    page: number = 1,
  ): Promise<{ data: LeaderboardDocument[]; total: number }> {
    const skip = (page - 1) * limit;

    const findQuery = {
      period,
      game_mode: mode ?? null,
    };

    const findDocs = await this.leaderboardModel
      .find(findQuery)
      .sort({ leaderboardScore: -1 })
      .limit(limit)
      .skip(skip);

    const totalDocs = await this.leaderboardModel.countDocuments(findQuery);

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
    user_id: string,
    game_mode: string | null = null,
    period: LeaderboardPeriod,
  ) {
    const pipeline = [
      {
        $match: {
          game_mode: game_mode !== null ? new Types.ObjectId(game_mode) : null,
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
          user_id: new Types.ObjectId(user_id),
        } as any,
      },
      {
        $project: {
          _id: 0,
          rank: 1,
          user_id: 1,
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
