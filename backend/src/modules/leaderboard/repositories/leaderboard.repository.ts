import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  Leaderboard,
  LeaderboardDocument,
  LeaderboardScope,
} from '../schemas/leaderboard.schema';
import { CreateLeaderboardDto } from '../dto/create-leaderboard.dto';

@Injectable()
export class LeaderboardRepository {
  constructor(
    @InjectModel(Leaderboard.name)
    private leaderboardModel: Model<LeaderboardDocument>,
  ) {}

  async create(data: CreateLeaderboardDto): Promise<LeaderboardDocument> {
    const leaderboard = new this.leaderboardModel(data);

    leaderboard.leaderboardScore =
      leaderboard.totalDriftScore * 1.0 +
      leaderboard.wins * 800 +
      leaderboard.totalXp * 0.3 +
      leaderboard.matchesPlayed * 10;

    // const findQuery =
    //   data.game_mode && data.game_mode.length > 0
    //     ? {
    //         scope: leaderboard.scope,
    //         game_mode: data.game_mode,
    //         leaderboardScore: { $gt: { value: leaderboard.leaderboardScore } },
    //       }
    //     : {
    //         scope: leaderboard.scope,
    //         leaderboardScore: { $gt: { value: leaderboard.leaderboardScore } },
    //       };

    // const findPlayerAboveMe = await this.leaderboardModel.countDocuments({
    //   where: findQuery,
    // });

    // console.log('findPlayerAboveMe: ', findPlayerAboveMe);

    // leaderboard.rank = findPlayerAboveMe + 1;

    return await leaderboard.save();
  }

  async findByUserId(
    user_id: string,
    scope: LeaderboardScope,
    game_mode?: string,
  ): Promise<LeaderboardDocument | null> {
    const findQuery =
      game_mode && game_mode.length > 0
        ? {
            user_id,
            scope,
            game_mode,
          }
        : {
            user_id,
            scope,
          };

    const findLeaderboard = await this.leaderboardModel.findOne(findQuery);

    return findLeaderboard;
  }

  async findById(id: string): Promise<LeaderboardDocument | null> {
    const findLeaderboard = await this.leaderboardModel.findOne({ _id: id });

    return findLeaderboard;
  }

  async findAll(): Promise<LeaderboardDocument[]> {
    return await this.leaderboardModel.find({});
  }

  async update(
    id: string,
    data: Partial<LeaderboardDocument>,
  ): Promise<LeaderboardDocument | null> {
    const findLeaderboard = await this.findById(id);

    if (!findLeaderboard) {
      throw new NotFoundException('Leaderboard do not found!');
    }

    Object.assign(findLeaderboard, data);

    findLeaderboard.leaderboardScore =
      findLeaderboard.totalDriftScore * 1.0 +
      findLeaderboard.wins * 800 +
      findLeaderboard.totalXp * 0.3 +
      findLeaderboard.matchesPlayed * 10;

    const updatedLeaderboard = await this.leaderboardModel.findByIdAndUpdate(
      id,
      {
        totalDriftScore: findLeaderboard.totalDriftScore,
        totalXp: findLeaderboard.totalXp,
        matchesPlayed: findLeaderboard.matchesPlayed,
        wins: findLeaderboard.wins,
        leaderboardScore: findLeaderboard.leaderboardScore,
      },
      { returnDocument: 'after' },
    );

    // console.log('updatedLeaderboard: ', updatedLeaderboard);

    return updatedLeaderboard;
  }

  async delete(id: string): Promise<LeaderboardDocument | null> {
    return await this.leaderboardModel.findByIdAndDelete(id);
  }
}
