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
import { SeasonService } from '../season/season.service';
import { LeaderboardTableResDoc } from './types/leaderboard.type';
import { FriendReqService } from '../friend-req/friend-req.service';

@Injectable()
export class LeaderboardService {
  constructor(
    private readonly leaderboardRepo: LeaderboardRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly gameModeService: GamemodeService,
    private readonly gameSettService: GameSettingService,
    private readonly seasonService: SeasonService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendReqService: FriendReqService,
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

  // async getLeaderboard(
  //   mode: string | null,
  //   period: LeaderboardPeriod,
  //   limit: number = 50,
  //   page: number = 1,
  //   user_id: string,
  //   _projection?: MongoProjection,
  // ) {
  //   try {
  //     const leaderBoard = await this.leaderboardRepo.getLeaderboardWithUsers(
  //       mode ?? null,
  //       period,
  //       limit,
  //       page,
  //     );
  //
  //     if (!leaderBoard || leaderBoard.data.length <= 0) {
  //       return {
  //         total: leaderBoard.total,
  //         user: {},
  //         data: [],
  //         limit,
  //         page,
  //       };
  //     }
  //
  //     const user = await this.leaderboardRepo.getUserRank(
  //       user_id,
  //       mode ?? null,
  //       period,
  //     );
  //
  //     return {
  //       total: leaderBoard.total,
  //       user: {
  //         rank: user.rank,
  //         totalDriftScore: user.totalDriftScore,
  //         totalXp: user.totalXp,
  //         leaderboardScore: user.leaderboardScore,
  //       },
  //       data: leaderBoard.data,
  //       limit,
  //       page,
  //     };
  //   } catch (error) {
  //     console.log(error);
  //     throw error;
  //   }
  // }

  async getLeaderboard(
    mode: string | null,
    period: LeaderboardPeriod,
    user_id: string,
    isGlobal: boolean = true,
    _projection?: MongoProjection,
  ): Promise<LeaderboardTableResDoc> {
    try {
      let scopedUserIds: string[] | undefined;

      if (!isGlobal) {
        const friendIds = await this.friendReqService.getAllFriendIds(user_id);
        // Friends board: only friends + the requesting user.
        scopedUserIds = Array.from(new Set([user_id, ...friendIds]));
      }

      const limit = scopedUserIds
        ? Math.max(scopedUserIds.length, 1)
        : 100;

      const [activeSeason, leaderBoard] = await Promise.all([
        this.seasonService.requireActiveSeason(),
        this.leaderboardRepo.getLeaderboardWithUsers(
          mode ?? null,
          period,
          limit,
          1,
          scopedUserIds,
        ),
      ]);

      const seasonName =
        typeof activeSeason.name === 'object' && activeSeason.name
          ? (activeSeason.name.en ?? '')
          : String(activeSeason.name ?? '');

      const season = {
        name: seasonName,
        endsAt: new Date(activeSeason.endDate).toISOString(),
      };

      if (!leaderBoard || leaderBoard.data.length <= 0) {
        return {
          season,
          user: {},
          data: [],
        };
      }

      const user = await this.leaderboardRepo.getUserRank(
        user_id,
        mode ?? null,
        period,
        scopedUserIds,
      );

      return {
        season,
        user: {
          position: user.rank,
          rating: user.totalDriftScore ?? 0,
          position_change: '0',
        },
        data: leaderBoard.data.map((row) => ({
          playerId: row.user_id ?? '',
          position: row.rank ?? 0,
          first_name: row.first_name ?? '',
          avatar_id: row.avatar_id ?? 0,
          equipped_avatarFrame: row.equipped_avatarFrame ?? 0,
          equipped_nameFrame: row.equipped_nameFrame ?? 0,
          rating: row.totalDriftScore ?? 0,
          status: row.status ?? 0,
        })),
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

        // Apply simulated period-wise match scores so rankings differ by period.
        await this.seedPeriodVariedMatchScores(
          findUsers.map((usr) => String(usr._id)),
        );
      }

      return { ok: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Writes different drift scores per period (and modes) so /leaderboard/table
   * shows distinct ranks by period. Applies a period bias on every existing
   * board doc, then overlays stronger simulated match scores for a sample.
   */
  async seedPeriodVariedMatchScores(userIds: string[]): Promise<void> {
    // Period-specific bias on ALL existing rows so top ranks also diverge.
    await this.leaderboardRepo.applyPeriodRankDivergence();

    const sample = userIds.slice(0, Math.min(userIds.length, 40));
    if (sample.length === 0) {
      return;
    }

    const gameModes = await this.gameModeService.findAll(
      undefined,
      undefined,
      true,
      sample[0],
      Language.ENGLISH,
      { _id: 1 },
    );
    const modeIds =
      gameModes?.data?.length > 0 ? gameModes.data.map((md) => md.id) : [];

    // Global + all modes so every board can diverge by period.
    const boards: Array<string | null> = [
      null,
      ...modeIds.map((id) => String(id)),
    ];

    const periods = [
      LeaderboardPeriod.ALL_TIME,
      LeaderboardPeriod.DAILY,
      LeaderboardPeriod.WEEKLY,
      LeaderboardPeriod.MONTHLY,
    ];

    const updates: Promise<void>[] = [];

    sample.forEach((userId, idx) => {
      for (const period of periods) {
        for (const gameMode of boards) {
          // Base skill + period bias + mode bias → different ordering per period.
          const score =
            (idx + 1) * 1000 +
            period * 1750 +
            ((idx * (period + 3)) % 11) * 130 +
            (gameMode ? 400 : 0) -
            idx * period * 40;

          updates.push(
            this.leaderboardRepo.applySimulatedMatchScore({
              userId,
              period,
              gameMode,
              totalDriftScore: Math.max(0, score),
              totalXp: Math.max(0, Math.floor(score / 10)),
              matchesPlayed: period + 1 + (idx % 3),
            }),
          );
        }
      }
    });

    await Promise.all(updates);
  }
}
