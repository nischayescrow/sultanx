import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import { UserService } from 'src/modules/user/user.service';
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
    private readonly userService: UserService,
  ) {}

  async create(data: CreateLeaderboardDto): Promise<LeaderboardDocument> {
    const leaderboard = new this.leaderboardModel(data);

    leaderboard.leaderboardScore =
      leaderboard.totalDriftScore * 1.0 +
      leaderboard.wins * 800 +
      leaderboard.totalXp * 0.3 +
      leaderboard.matchesPlayed * 10;

    const findPlayerAboveMe = await this.leaderboardModel.countDocuments({
      scope: leaderboard.scope,
      leaderboardScore: { $ge: { value: leaderboard.leaderboardScore } },
    });

    leaderboard.rank = findPlayerAboveMe + 1;

    return await leaderboard.save();
  }

  async findByUserId(
    user_id: string,
    scope: LeaderboardScope,
  ): Promise<LeaderboardDocument | null> {
    const findLeaderboard = await this.leaderboardModel.findOne({
      user_id,
      scope,
    });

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
    const updatedLeaderboard = await this.leaderboardModel.findByIdAndUpdate(
      id,
      data,
      { returnDocument: 'after' },
    );

    // console.log('updatedLeaderboard: ', updatedLeaderboard);

    return updatedLeaderboard;
  }

  async delete(id: string): Promise<LeaderboardDocument | null> {
    return await this.leaderboardModel.findByIdAndDelete(id);
  }
}
