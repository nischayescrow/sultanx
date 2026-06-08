import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateLeaderboardDto } from './dto/create-leaderboard.dto';
import { UpdateLeaderboardDto } from './dto/update-leaderboard.dto';
import { LeaderboardRepository } from './repositories/leaderboard.repository';
import { UserService } from '../user/user.service';
import {
  LeaderboardDocument,
  LeaderboardPeriod,
} from './schemas/leaderboard.schema';
import { isObjectIdOrHexString } from 'mongoose';
import {
  GlobalLeaderboardDoc,
  LeaderBaordResDoc,
  UpdateUserLeaderboardData,
} from './types/leaderboard.type';
import { GamemodeService } from '../gamemode/gamemode.service';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { GameSettingService } from '../game-setting/game-setting.service';

@Injectable()
export class LeaderboardService {
  constructor(
    private readonly leaderboardRepo: LeaderboardRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly gameModeService: GamemodeService,
    private readonly gameSettService: GameSettingService,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid id!');
      }

      const findLeaderboard = await this.leaderboardRepo.findById(id);

      // console.log('findById', findLeaderboard);

      if (!findLeaderboard) {
        throw new NotFoundException('Leaderboard do not found!');
      }

      const data: LeaderBaordResDoc = {
        id: findLeaderboard.id,
        user_id: findLeaderboard.user_id,
        game_mode: findLeaderboard.game_mode,
        totalDriftScore: findLeaderboard.totalDriftScore,
        totalXp: findLeaderboard.totalXp,
        matchesPlayed: findLeaderboard.matchesPlayed,
        wins: findLeaderboard.wins,
        leaderboardScore: findLeaderboard.leaderboardScore,
        createdAt: findLeaderboard.createdAt,
        updatedAt: findLeaderboard.updatedAt,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(
    user_id: string,
    prediod: LeaderboardPeriod,
    game_mode: string | null = null,
  ) {
    try {
      if (!isObjectIdOrHexString(user_id)) {
        throw new BadRequestException('Invalid user id!');
      }

      if (game_mode && !isObjectIdOrHexString(game_mode)) {
        throw new BadRequestException('Invalid user game mode!');
      }

      const findUser = await this.userService.findById(user_id, true);

      // console.log('findByUserId-findUser: ', findUser);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      const findLeaderboard = await this.leaderboardRepo.findByUserId(
        findUser.data.id,
        prediod,
        game_mode,
      );

      // console.log('findById', findLeaderboard);

      if (!findLeaderboard) {
        throw new NotFoundException('Leaderboard do not found!');
      }

      const data: LeaderBaordResDoc = {
        id: findLeaderboard.id,
        user_id: findLeaderboard.user_id,
        game_mode: findLeaderboard.game_mode,
        totalDriftScore: findLeaderboard.totalDriftScore,
        totalXp: findLeaderboard.totalXp,
        matchesPlayed: findLeaderboard.matchesPlayed,
        wins: findLeaderboard.wins,
        leaderboardScore: findLeaderboard.leaderboardScore,
        createdAt: findLeaderboard.createdAt,
        updatedAt: findLeaderboard.updatedAt,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createLeaderboardDto: CreateLeaderboardDto) {
    try {
      const isObjectId = isObjectIdOrHexString(createLeaderboardDto.user_id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid user user_id!');
      }

      const findUser = await this.userService.findById(
        createLeaderboardDto.user_id,
        true,
      );

      // console.log('findByUserId-findUser: ', findUser);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      const findLeaderboard = await this.leaderboardRepo.findByUserId(
        createLeaderboardDto.user_id,
        createLeaderboardDto.period,
        createLeaderboardDto.game_mode,
      );

      // console.log('findLeaderboard: ', findLeaderboard);

      if (findLeaderboard) {
        throw new BadRequestException('User already have Leaderboard!');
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

  async createUserLeaderBoards(user_id: string) {
    const PERIODS = [0, 1, 2, 3]; // LeaderboardPeriod   ALL_TIME = 0, DAILY = 1,WEEKLY = 2,MONTHLY = 3,
    const userLang = await this.gameSettService.getUserLang(user_id);
    const findUser = await this.userService.findById(user_id, true);

    // console.log('findUser: ', findUser);

    const gameModes = await this.gameModeService.findAll(10, 1, true, user_id);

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
              user_id,
              game_mode: md === 'global' ? undefined : md,
              period: prd,
            });
          }),
        );
      }),
    );
  }

  async updateById(id: string, updateLeaderboardDto: UpdateLeaderboardDto) {
    try {
      const findDoc = await this.findById(id);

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

  async updateUserLeaderBoards(data: UpdateUserLeaderboardData) {
    const PERIODS = [0, 1, 2, 3]; // LeaderboardPeriod   ALL_TIME = 0, DAILY = 1,WEEKLY = 2,MONTHLY = 3,

    const findUser = await this.userService.findById(data.user_id, true);

    if (!findUser || !findUser.data) {
      throw new BadRequestException('User do not found!');
    }

    // console.log('findUser: ', findUser);

    const gameMode = await this.gameModeService.findById(data.game_mode);

    const userGlobalLeaderBoars: LeaderBaordResDoc[] = await Promise.all(
      PERIODS.map(async (prd) => {
        const leaderBoard = await this.findByUserId(
          findUser.data?.id as string,
          prd,
        );
        return leaderBoard.data;
      }),
    );

    const userModeLeaderBoars: LeaderBaordResDoc[] = await Promise.all(
      PERIODS.map(async (prd) => {
        const leaderBoard = await this.findByUserId(
          findUser.data?.id as string,
          prd,
          gameMode.data.id,
        );

        return leaderBoard.data;
      }),
    );

    const totalBoards: LeaderBaordResDoc[] = [
      ...userGlobalLeaderBoars,
      ...userModeLeaderBoars,
    ];

    await Promise.all(
      totalBoards.map(async (brd) => {
        await this.updateById(brd.id, {
          totalDriftScore: (brd.totalDriftScore ?? 0) + data.driftScore,
          totalXp: (brd.totalXp ?? 0) + data.xp,
        });
      }),
    );
  }

  async deleteById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid id!');
      }

      await this.findById(id);

      // console.log('UpdateId: ', id);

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
      const isObjectId = isObjectIdOrHexString(user_id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid id!');
      }

      const findUserAllDocs =
        await this.leaderboardRepo.findByUserIdAll(user_id);

      await Promise.all(
        findUserAllDocs.map(async (brd) => {
          await this.deleteById(brd.id);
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
    limit: number,
    page: number,
    user_id: string,
  ) {
    const leaderBoard = await this.leaderboardRepo.getLeaderboard(
      mode ?? null,
      period,
      limit,
      page,
    );

    if (!leaderBoard || leaderBoard.data.length <= 0) {
      throw new NotFoundException('Leaderboard has no records!');
    }

    if (leaderBoard && leaderBoard.data.length > 0) {
      const result = await Promise.all(
        leaderBoard.data.map(async (doc: LeaderboardDocument, inx: number) => {
          const findUser = await this.userService.findById(
            String(doc.user_id),
            true,
          );

          if (!findUser || !findUser.data) {
            // console.log('User do not found!: ', String(doc.user_id));
            // throw new BadRequestException('User do not found!');
            return null;
          }

          return {
            id: doc.id,
            rank: (page - 1) * limit + inx + 1,
            user_id: doc.user_id,
            first_name: findUser.data.first_name,
            last_name: findUser.data.last_name,
            auth_id: findUser.data.auth_id,
            picture: findUser.data.picture,
            avatar_id: findUser.data.avatar_id,
            totalDriftScore: doc.totalDriftScore,
            totalXp: doc.totalXp,
            matchesPlayed: doc.matchesPlayed,
            wins: doc.wins,
            leaderboardScore: doc.leaderboardScore,
          };
        }),
      );

      const data: GlobalLeaderboardDoc[] = result.filter((rs) => rs !== null);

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
  }

  async resetAllLeaderboards(period: LeaderboardPeriod) {
    await this.leaderboardRepo.resetBoardsByPeriod(period);
  }

  async seedLeaderboard() {
    const findUsers = await this.userService.findAll();

    if (findUsers.data && findUsers.data.length > 0) {
      await Promise.all(
        findUsers.data.map(async (usr) => {
          await this.createUserLeaderBoards(usr.id);
        }),
      );
    }

    return { ok: true };
  }
}
