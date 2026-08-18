import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CreateLeaderboardDto,
  UpdateLeaderboardDto,
} from './dto/create-leaderboard.dto';
import { LeaderboardRepository } from './repositories/leaderboard.repository';
import { UserService } from '../user/user.service';
import { Leaderboard, LeaderboardPeriod } from './schemas/leaderboard.schema';
import { GamemodeService } from '../gamemode/gamemode.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { Language } from '../game-setting/schemas/game-setting.schema';

@Injectable()
export class LeaderboardService {
  constructor(
    private readonly leaderboardRepo: LeaderboardRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly gameModeService: GamemodeService,
    private readonly gameSettService: GameSettingService,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Leaderboard>> {
    try {
      const findLeaderboard = await this.leaderboardRepo.findById(
        id,
        projection,
      );

      return findLeaderboard;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(
    userId: string,
    prediod: LeaderboardPeriod,
    gameMode: string | null = null,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Leaderboard>> {
    try {
      const findLeaderboard = await this.leaderboardRepo.findByUserId(
        userId,
        prediod,
        gameMode,
        projection,
      );

      return findLeaderboard;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createLeaderboardDto: CreateLeaderboardDto) {
    try {
      try {
        const findLeaderboard = await this.leaderboardRepo.findByUserId(
          createLeaderboardDto.userId,
          createLeaderboardDto.period,
          createLeaderboardDto.gameMode,
        );

        if (findLeaderboard) {
          throw new BadRequestException('User already have Leaderboard!');
        }
      } catch (error) {
        if (!(error instanceof NotFoundException)) {
          throw error;
        }
      }

      await this.leaderboardRepo.create(createLeaderboardDto);

      return {
        message: 'Leaderboard Record created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async createUserLeaderBoards(userId: string) {
    try {
      const PERIODS = [0, 1, 2, 3]; // LeaderboardPeriod   ALL_TIME = 0, DAILY = 1,WEEKLY = 2,MONTHLY = 3,

      const gameModes = await this.gameModeService.findAll(
        undefined,
        undefined,
        true,
        userId,
        Language.ENGLISH,
        { _id: 1 },
      );

      const gameModeIds =
        gameModes && gameModes.data.length > 0
          ? gameModes.data.map((md) => md.id)
          : [];

      const totalModes = ['global', ...gameModeIds];

      const existing = await this.leaderboardRepo.findByUserIdAll(userId, {
        gameMode: 1,
        period: 1,
      });

      const existingKeys = new Set(
        existing.map((doc) => `${doc.gameMode ?? 'global'}-${doc.period}`),
      );

      const leaderboards = totalModes
        .flatMap((md) =>
          PERIODS.map((prd) => ({
            userId,
            gameMode: md === 'global' ? undefined : md,
            period: prd,
          })),
        )
        .filter(
          (lb) => !existingKeys.has(`${lb.gameMode ?? 'global'}-${lb.period}`),
        );

      // console.log('leaderboards: ', JSON.stringify(leaderboards, null, 2));

      await this.leaderboardRepo.createMany(leaderboards);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateLeaderboardDto: UpdateLeaderboardDto) {
    try {
      updateLeaderboardDto =
        removeUndefined<UpdateLeaderboardDto>(updateLeaderboardDto);

      await this.leaderboardRepo.update(id, updateLeaderboardDto);

      return {
        status: true,
        message: 'Leaderboard Record updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateUserLeaderBoards(
    userId: string,
    data: Omit<UpdateLeaderboardDto, 'userId'>,
  ) {
    try {
      await this.leaderboardRepo.updateUserAllDocScore(userId, {
        gameMode: data.gameMode,
        totalDriftScore: data.totalDriftScore,
        totalXp: data.totalXp,
      });
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      // await this.findById(id);

      await this.leaderboardRepo.delete(id);

      return {
        message: 'Leaderboard Record deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(user_id: string) {
    try {
      await this.leaderboardRepo.deleteByUserId(user_id);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getLeaderboard(
    mode: string | null,
    period: LeaderboardPeriod,
    limit: number = 50,
    page: number = 1,
    user_id: string,
    _projection?: MongoProjection,
  ) {
    try {
      const leaderBoard = await this.leaderboardRepo.getLeaderboardWithUsers(
        mode ?? null,
        period,
        limit,
        page,
      );

      if (!leaderBoard || leaderBoard.data.length <= 0) {
        return {
          total: leaderBoard.total,
          user: {},
          data: [],
          limit,
          page,
        };
      }

      const user = await this.leaderboardRepo.getUserRank(
        user_id,
        mode ?? null,
        period,
      );

      return {
        total: leaderBoard.total,
        user: {
          rank: user.rank,
          totalDriftScore: user.totalDriftScore,
          totalXp: user.totalXp,
          leaderboardScore: user.leaderboardScore,
        },
        data: leaderBoard.data,
        limit,
        page,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async resetAllLeaderboards(period: LeaderboardPeriod) {
    try {
      await this.leaderboardRepo.resetBoardsByPeriod(period);
      return { ok: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async seedLeaderboard() {
    try {
      const findUsers = await this.userService.findAll({ _id: 1 });

      if (findUsers && findUsers.length > 0) {
        await Promise.all(
          findUsers.map(async (usr) => {
            await this.createUserLeaderBoards(String(usr._id));
          }),
        );
      }

      return { ok: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
