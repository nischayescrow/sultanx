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
        { _id: 1 },
      );

      const gameModeIds =
        gameModes && gameModes.data.length > 0
          ? gameModes.data.map((md) => md.id)
          : [];

      // console.log('gameModes: ', gameModes);

      const totalModes = ['global', ...gameModeIds];

      await Promise.all(
        totalModes.map(async (md) => {
          await Promise.all(
            PERIODS.map(async (prd) => {
              await this.create({
                userId,
                gameMode: md === 'global' ? undefined : md,
                period: prd,
              });
            }),
          );
        }),
      );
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
      const PERIODS = [0, 1, 2, 3]; // LeaderboardPeriod   ALL_TIME = 0, DAILY = 1,WEEKLY = 2,MONTHLY = 3,

      // console.log('findUser: ', findUser);

      const gameMode = await this.gameModeService.findById(
        String(data.gameMode),
        undefined,
        { _id: 1 },
      );

      const userGlobalLeaderBoars: MongoEntity<Leaderboard>[] =
        await Promise.all(
          PERIODS.map(async (prd) => {
            const leaderBoard = await this.findByUserId(userId, prd);
            return leaderBoard;
          }),
        );

      const userModeLeaderBoars: MongoEntity<Leaderboard>[] = await Promise.all(
        PERIODS.map(async (prd) => {
          const leaderBoard = await this.findByUserId(
            userId,
            prd,
            String(gameMode.data._id),
          );

          return leaderBoard;
        }),
      );

      const totalBoards: MongoEntity<Leaderboard>[] = [
        ...userGlobalLeaderBoars,
        ...userModeLeaderBoars,
      ];

      await Promise.all(
        totalBoards.map(async (brd) => {
          await this.updateById(String(brd._id), {
            totalDriftScore:
              (brd.totalDriftScore ?? 0) + (data.totalDriftScore ?? 0),
            totalXp: (brd.totalXp ?? 0) + (data.totalXp ?? 0),
          });
        }),
      );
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
      const findUserAllDocs = await this.leaderboardRepo.findByUserIdAll(
        user_id,
        { _id: 1 },
      );

      if (!findUserAllDocs || findUserAllDocs.length < 1) {
        return { status: true };
      }

      await Promise.all(
        findUserAllDocs.map(async (brd) => {
          await this.deleteById(String(brd._id));
        }),
      );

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
            const findUser = await this.userService.findByIdFullDoc(
              String(doc.userId),
              true,
            );

            if (!findUser) {
              return null;
            }

            const response: Partial<LeaderBaordResDoc> = {
              id: String(doc._id),
              rank: (page - 1) * limit + inx + 1,
              user_id: String(doc.userId),
              first_name: findUser.firstName,
              last_name: findUser.lastName,
              auth_id: String(findUser.authId),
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
