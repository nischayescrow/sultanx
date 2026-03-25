import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model } from 'mongoose';
import {
  Leaderboard,
  LeaderboardDocument,
  LeaderboardScope,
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
    data: UpdateLeaderboardDto,
    id: string,
  ): Promise<LeaderboardDocument | null> {
    const findLeaderboardDoc = (await this.findById(id)) as LeaderboardDocument;

    Object.assign(findLeaderboardDoc, data);

    findLeaderboardDoc.leaderboardScore =
      findLeaderboardDoc.totalDriftScore * 1.0 +
      findLeaderboardDoc.wins * 800 +
      findLeaderboardDoc.totalXp * 0.3 +
      findLeaderboardDoc.matchesPlayed * 10;

    const updatedLeaderboardDoc = await this.leaderboardModel.findByIdAndUpdate(
      id,
      {
        totalDriftScore: findLeaderboardDoc.totalDriftScore,
        totalXp: findLeaderboardDoc.totalXp,
        matchesPlayed: findLeaderboardDoc.matchesPlayed,
        wins: findLeaderboardDoc.wins,
        leaderboardScore: findLeaderboardDoc.leaderboardScore,
      },
      { returnDocument: 'after' },
    );

    // console.log('updatedLeaderboardDoc: ', updatedLeaderboardDoc);

    return updatedLeaderboardDoc;
  }

  async delete(id: string): Promise<LeaderboardDocument | null> {
    return await this.leaderboardModel.findByIdAndDelete(id);
  }
}
