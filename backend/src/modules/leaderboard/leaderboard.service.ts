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
import { LeaderBaordResDoc } from './types/leaderboard.type';
import { GamemodeService } from '../gamemode/gamemode.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { FindByIdFullUserType } from '../user/types/user.type';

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
    projection?: MongoProjection,
  ) {
    try {
      const leaderBoard = await this.leaderboardRepo.getLeaderboard(
        mode ?? null,
        period,
        limit,
        page,
        projection,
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

      if (leaderBoard && leaderBoard.data.length > 0) {
        const result: (Partial<LeaderBaordResDoc> | null)[] = await Promise.all(
          leaderBoard.data.map(async (doc, inx: number) => {
            let findUser: FindByIdFullUserType | null = null;
            try {
              findUser = await this.userService.findByIdFullDoc(
                String(doc.userId),
                false,
                undefined,
                {
                  playerId: 1,
                  firstName: 1,
                  lastName: 1,
                  picture: 1,
                  avatarId: 1,
                },
              );
            } catch {
              return null;
            }

            if (!findUser) {
              return null;
            }

            const response: Partial<LeaderBaordResDoc> = {
              id: String(doc._id),
              rank: (page - 1) * limit + inx + 1,
              user_id: findUser.playerId,
              first_name: findUser.firstName,
              last_name: findUser.lastName,
              picture: findUser.picture,
              avatar_id: findUser.avatarId,
              totalDriftScore: doc.totalDriftScore,
              totalXp: doc.totalXp,
              matchesPlayed: doc.matchesPlayed,
              wins: doc.wins,
              leaderboardScore: doc.leaderboardScore,
            };

            return removeUndefined<Partial<LeaderBaordResDoc>>(response);
          }),
        );

        const data: Partial<LeaderBaordResDoc>[] = result.filter(
          (rs) => rs !== null,
        );

        // Get user own rank info
        const user = await this.leaderboardRepo.getUserRank(
          user_id,
          mode ?? null,
          period,
        );

        // console.log('leaderboard-user: ', user);

        return {
          total: leaderBoard.total,
          user: {
            rank: user.rank,
            totalDriftScore: user.totalDriftScore,
            totalXp: user.totalXp,
            leaderboardScore: user.leaderboardScore,
          },
          data,
          limit,
          page,
        };
      }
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
