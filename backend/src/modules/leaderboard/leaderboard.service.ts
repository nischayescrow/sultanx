import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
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
import { Leaderboard, LeaderboardPeriod } from './schemas/leaderboard.schema';
import {
  GlobalLeaderboardDoc,
  LeaderboardFindAllResType,
  LeaderboardFullDoc,
  LeaderboardListDoc,
  LeaderboardSeedResult,
} from './types/leaderboard.type';

const ALL_PERIODS = [
  LeaderboardPeriod.ALL_TIME,
  LeaderboardPeriod.DAILY,
  LeaderboardPeriod.WEEKLY,
  LeaderboardPeriod.MONTHLY,
];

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

  async findByUserId(
    userId: string,
    period: LeaderboardPeriod,
    gameMode: string | null = null,
  ): Promise<{ data: LeaderboardFullDoc }> {
    const document = await this.leaderboardRepo.findByUserId(
      userId.trim(),
      period,
      gameMode,
    );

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
      query.period,
      query.globalOnly,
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

    if (createLeaderboardDto.gameMode) {
      await this.gameModeService.findById(createLeaderboardDto.gameMode);
    }

    try {
      await this.leaderboardRepo.findByUserId(
        createLeaderboardDto.userId,
        createLeaderboardDto.period,
        createLeaderboardDto.gameMode ?? null,
      );
      throw new BadRequestException(
        'Leaderboard progress already exists for this user.',
      );
    } catch (error) {
      if (!(error instanceof NotFoundException)) {
        throw error;
      }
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
    const totalModes = ['global', ...gameModeIds];
    const existing = await this.leaderboardRepo.findByUserIdAll(
      normalizedUserId,
      { gameMode: 1, period: 1 },
    );

    const existingKeys = new Set(
      existing.map((doc) => `${doc.gameMode ?? 'global'}-${doc.period}`),
    );

    const records: LeaderboardSeed[] = totalModes
      .flatMap((mode) =>
        ALL_PERIODS.map((period) => ({
          userId: normalizedUserId,
          gameMode: mode === 'global' ? null : mode,
          period,
        })),
      )
      .filter(
        (record) =>
          !existingKeys.has(`${record.gameMode ?? 'global'}-${record.period}`),
      );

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
    const records: LeaderboardSeed[] = userIds.flatMap((userId) =>
      ALL_PERIODS.map((period) => ({
        userId,
        gameMode: normalizedGameModeId,
        period,
      })),
    );

    const upserted = await this.leaderboardRepo.seedBatch(records, batchSize);
    return { upserted };
  }

  async seedLeaderboard(
    batchSize = 1000,
  ): Promise<LeaderboardSeedResult & { ok: true }> {
    const userIds = await this.userService.findAllIds();
    const gameModeIds = await this.gameModeService.findActiveIds();
    const totalModes = ['global', ...gameModeIds];

    const records: LeaderboardSeed[] = userIds.flatMap((userId) =>
      totalModes.flatMap((mode) =>
        ALL_PERIODS.map((period) => ({
          userId,
          gameMode: mode === 'global' ? null : mode,
          period,
        })),
      ),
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
    const current = await this.leaderboardRepo.findById(id.trim());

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

  async updateUserLeaderBoards(
    userId: string,
    data: Omit<UpdateLeaderboardDto, 'userId'>,
  ) {
    await this.assertUserExists(userId.trim());

    if (data.gameMode) {
      await this.gameModeService.findById(data.gameMode);
    }

    await this.leaderboardRepo.updateUserAllDocScore(userId.trim(), data);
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
            avatarId: findUser.data.avatarId,
            totalDriftScore: doc.totalDriftScore,
            totalXp: doc.totalXp,
            matchesPlayed: doc.matchesPlayed,
            wins: doc.wins,
            leaderboardScore: doc.leaderboardScore,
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
        totalDriftScore: user.totalDriftScore,
        totalXp: user.totalXp,
        leaderboardScore: user.leaderboardScore,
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
      gameMode: document.gameMode ? String(document.gameMode) : null,
      period: document.period,
      totalDriftScore: document.totalDriftScore,
      totalXp: document.totalXp,
      matchesPlayed: document.matchesPlayed,
      wins: document.wins,
      leaderboardScore: document.leaderboardScore,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
    };
  }

  private async toListDocument(
    document: MongoEntity<Leaderboard>,
  ): Promise<LeaderboardListDoc> {
    const user = await this.userService.findById(String(document.userId));
    const gameMode = document.gameMode
      ? await this.gameModeService.findById(String(document.gameMode))
      : null;

    return {
      id: String(document._id),
      userId: String(document.userId),
      userName: this.formatUserName(user.data?.firstName, user.data?.lastName),
      gameMode: document.gameMode ? String(document.gameMode) : null,
      gameModeName: gameMode?.data.name.en ?? null,
      period: document.period,
      totalDriftScore: document.totalDriftScore,
      totalXp: document.totalXp,
      matchesPlayed: document.matchesPlayed,
      wins: document.wins,
      leaderboardScore: document.leaderboardScore,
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
}
