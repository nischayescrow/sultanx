import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { isValidObjectId } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { GamemodeService } from '../gamemode/gamemode.service';
import { UserService } from '../user/user.service';
import {
  CreateLeaderboardDto,
  UpdateLeaderboardDto,
} from './dto/create-leaderboard.dto';
import { LeaderboardSearchQueryDto } from './dto/searchQuery.dto';
import {
  LeaderboardRepository,
  LeaderboardSeed,
} from './repositories/leaderboard.repository';
import {
  Leaderboard,
  LeaderboardPeriod,
  LEADERBOARD_PERIOD_SORT_FIELD,
} from './schemas/leaderboard.schema';
import {
  GlobalLeaderboardDoc,
  LeaderboardFindAllResType,
  LeaderboardFullDoc,
  LeaderboardListDoc,
  LeaderboardSeedResult,
} from './types/leaderboard.type';

@Injectable()
export class LeaderboardService {
  constructor(
    private readonly leaderboardRepo: LeaderboardRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => GamemodeService))
    private readonly gameModeService: GamemodeService,
  ) {}

  async findById(id: string): Promise<{ data: LeaderboardFullDoc }> {
    const document = await this.leaderboardRepo.findById(id.trim());
    return { data: this.toFullDocument(document) };
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
  ): Promise<LeaderboardFindAllResType> {
    const leaderboards = await this.leaderboardRepo.findAll(limit, page, all);
    return {
      data: await Promise.all(
        leaderboards.data.map((document) => this.toListDocument(document)),
      ),
      total: leaderboards.total,
      page,
      limit,
    };
  }

  async search(
    query: LeaderboardSearchQueryDto,
  ): Promise<LeaderboardFindAllResType> {
    const leaderboards = await this.leaderboardRepo.search(
      query.limit,
      query.page,
      query.text,
      query.gameMode,
    );

    return {
      data: leaderboards.data,
      total: leaderboards.total,
      page: query.page,
      limit: query.limit,
    };
  }

  async create(createLeaderboardDto: CreateLeaderboardDto) {
    await this.assertUserExists(createLeaderboardDto.userId);
    await this.gameModeService.findById(createLeaderboardDto.gameMode);

    const existing = await this.leaderboardRepo.findByUserAndMode(
      createLeaderboardDto.userId,
      createLeaderboardDto.gameMode,
    );

    if (existing) {
      throw new BadRequestException(
        'Leaderboard progress already exists for this user and game mode.',
      );
    }

    await this.leaderboardRepo.create(createLeaderboardDto);

    return {
      message: 'Leaderboard record created successfully',
    };
  }

  async createUserLeaderBoards(userId: string): Promise<{ upserted: number }> {
    const normalizedUserId = userId.trim();
    await this.assertUserExists(normalizedUserId);

    const gameModeIds = await this.gameModeService.findActiveIds();
    const existing = await this.leaderboardRepo.findByUserIdAll(
      normalizedUserId,
      { gameMode: 1 },
    );

    const existingModes = new Set(existing.map((doc) => String(doc.gameMode)));
    const records: LeaderboardSeed[] = gameModeIds
      .filter((modeId) => !existingModes.has(modeId))
      .map((gameMode) => ({
        userId: normalizedUserId,
        gameMode,
      }));

    const upserted = await this.leaderboardRepo.seedBatch(records);
    return { upserted };
  }

  async seedGameModeLeaderboards(
    gameModeId: string,
    batchSize = 1000,
  ): Promise<{ upserted: number }> {
    const normalizedGameModeId = gameModeId.trim();
    await this.gameModeService.findById(normalizedGameModeId);

    const userIds = await this.userService.findAllIds();
    const records: LeaderboardSeed[] = userIds.map((userId) => ({
      userId,
      gameMode: normalizedGameModeId,
    }));

    const upserted = await this.leaderboardRepo.seedBatch(records, batchSize);
    return { upserted };
  }

  async seedLeaderboard(
    batchSize = 1000,
  ): Promise<LeaderboardSeedResult & { ok: true }> {
    const userIds = await this.userService.findAllIds();
    const gameModeIds = await this.gameModeService.findActiveIds();

    const records: LeaderboardSeed[] = userIds.flatMap((userId) =>
      gameModeIds.map((gameMode) => ({
        userId,
        gameMode,
      })),
    );

    const upserted = await this.leaderboardRepo.seedBatch(records, batchSize);

    return {
      ok: true,
      usersProcessed: userIds.length,
      gameModesProcessed: gameModeIds.length,
      upserted,
    };
  }

  async updateById(id: string, updateLeaderboardDto: UpdateLeaderboardDto) {
    await this.leaderboardRepo.findById(id.trim());

    if (updateLeaderboardDto.userId) {
      await this.assertUserExists(updateLeaderboardDto.userId);
    }

    if (updateLeaderboardDto.gameMode) {
      await this.gameModeService.findById(updateLeaderboardDto.gameMode);
    }

    await this.leaderboardRepo.update(id.trim(), updateLeaderboardDto);

    return {
      status: true,
      message: 'Leaderboard record updated successfully',
    };
  }

  async deleteById(id: string) {
    await this.leaderboardRepo.findById(id.trim());
    await this.leaderboardRepo.deleteById(id.trim());

    return {
      message: 'Leaderboard record deleted successfully',
    };
  }

  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    await this.leaderboardRepo.deleteByUserId(userId.trim());
    return { status: true };
  }

  async getLeaderboard(
    mode: string | null,
    period: LeaderboardPeriod,
    limit: number,
    page: number,
    userId: string,
  ) {
    const leaderBoard = await this.leaderboardRepo.getLeaderboard(
      mode ?? null,
      period,
      limit,
      page,
    );

    if (!leaderBoard || leaderBoard.data.length <= 0) {
      return {
        total: leaderBoard?.total ?? 0,
        user: {},
        data: [],
        limit,
        page,
      };
    }

    const sortField = LEADERBOARD_PERIOD_SORT_FIELD[period];
    const data = (
      await Promise.all(
        leaderBoard.data.map(async (doc, index) => {
          const findUser = await this.userService.findById(String(doc.userId));

          if (!findUser?.data) {
            return null;
          }

          return {
            id: String(doc._id),
            rank: (page - 1) * limit + index + 1,
            userId: String(doc.userId),
            firstName: findUser.data.firstName,
            lastName: findUser.data.lastName,
            picture: findUser.data.picture,
            dailyRankXp: doc.dailyRankXp,
            weeklyRankXp: doc.weeklyRankXp,
            seasonRankXp: doc.seasonRankXp,
            rankXp: doc[sortField] ?? 0,
          };
        }),
      )
    ).filter((row) => row !== null) as GlobalLeaderboardDoc[];

    const user = await this.leaderboardRepo.getUserRank(
      userId,
      mode ?? null,
      period,
    );

    return {
      total: leaderBoard.total,
      user: {
        rank: user.rank,
        dailyRankXp: user.dailyRankXp,
        weeklyRankXp: user.weeklyRankXp,
        seasonRankXp: user.seasonRankXp,
        rankXp: user.rankXp,
      },
      data,
      limit,
      page,
    };
  }

  async resetAllLeaderboards(period: LeaderboardPeriod) {
    await this.leaderboardRepo.resetBoardsByPeriod(period);
    return { ok: true };
  }

  private toFullDocument(
    document: MongoEntity<Leaderboard>,
  ): LeaderboardFullDoc {
    return {
      id: String(document._id),
      userId: String(document.userId),
      gameMode: String(document.gameMode),
      dailyRankXp: document.dailyRankXp,
      weeklyRankXp: document.weeklyRankXp,
      seasonRankXp: document.seasonRankXp,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
    };
  }

  private async toListDocument(
    document: MongoEntity<Leaderboard>,
  ): Promise<LeaderboardListDoc> {
    const user = await this.userService.findById(String(document.userId));
    const gameMode = await this.gameModeService.findById(
      String(document.gameMode),
    );

    return {
      id: String(document._id),
      userId: String(document.userId),
      userName: this.formatUserName(user.data?.firstName, user.data?.lastName),
      gameMode: String(document.gameMode),
      gameModeName: gameMode?.data.name.en ?? null,
      dailyRankXp: document.dailyRankXp,
      weeklyRankXp: document.weeklyRankXp,
      seasonRankXp: document.seasonRankXp,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
    };
  }

  private formatUserName(
    firstName?: string | null,
    lastName?: string | null,
  ): string {
    return `${firstName ?? ''}${lastName ? ` ${lastName}` : ''}`.trim();
  }

  private async assertUserExists(userId: string): Promise<void> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const user = await this.userService.findById(userId.trim());

    if (!user?.data) {
      throwNotFoundException('User not found.', userId);
    }
  }

  /** Same rule as DriftGame: only active non-admin players are on the table. */
  async setEligibleForUser(userId: string, eligible: boolean): Promise<void> {
    await this.leaderboardRepo.setEligibleByUserId(userId, eligible);
  }

  /** Removes the per-user leaderboard rows seeded for a game mode. */
  async deleteByGameMode(gameModeId: string): Promise<number> {
    return this.leaderboardRepo.deleteByGameMode(gameModeId);
  }
}
