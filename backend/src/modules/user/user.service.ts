import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { Language, MongoEntity } from '@/types/common.type';
import { AchievementProgressService } from '../achievement-progress/achievement-progress.service';
import { RewardProgressService } from '../daily-reward/reward-progress.service';
import { DefaultGameSetting } from '../game-setting/schemas/game-setting.schema';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { RedisService } from '../redis/redis.service';
import { CreateUserDto, UpdateUserDto } from './dto/create-user.dto';
import { UserRepository } from './repositories/user.repository';
import { User, UserAccStatus } from './schemas/user.schema';
import {
  UserDoc,
  UserFindAllResType,
  UserFullDoc,
} from './types/user.type';

@Injectable()
export class UserService {
  constructor(
    private readonly userRepo: UserRepository,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettingService: GameSettingService,
    @Inject(forwardRef(() => LeaderboardService))
    private readonly leaderBoardService: LeaderboardService,
    @Inject(forwardRef(() => RewardProgressService))
    private readonly rewardProgressService: RewardProgressService,
    @Inject(forwardRef(() => AchievementProgressService))
    private readonly achievementProgressService: AchievementProgressService,
    private readonly playerRankService: PlayerRankService,
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string): Promise<{ data: UserFullDoc }> {
    const userId = id.trim();

    if (!isObjectIdOrHexString(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    let user: MongoEntity<User> | null = null;
    const cached = await this.redisService.get(
      `userData:${userId}:full:lang:${Language.ENGLISH}`,
    );

    if (cached) {
      user = JSON.parse(cached) as MongoEntity<User> & { rankText?: string };
    }

    if (!user) {
      user = await this.userRepo.findById(userId);
    }

    if (!user) {
      throw new NotFoundException('User do not found!');
    }

    return { data: await this.toFullDocument(user) };
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
  ): Promise<UserFindAllResType> {
    const users = await this.userRepo.findAll(limit, page, all);

    return {
      data: await Promise.all(
        users.data.map((user) => this.toEnglishDocument(user)),
      ),
      total: users.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<UserFindAllResType> {
    const users = await this.userRepo.search(text.trim(), limit, page);

    return {
      data: await Promise.all(
        users.data.map((user) => this.toEnglishDocument(user)),
      ),
      total: users.total,
      page,
      limit,
    };
  }

  async findAllIds(): Promise<string[]> {
    const userIds = await this.userRepo.findAllIds();
    return userIds.map((id) => String(id));
  }

  async create(dto: CreateUserDto) {
    const created = await this.userRepo.create({
      ...dto,
      accStatus: dto.accStatus ?? UserAccStatus.ACTIVE,
    });
    const userId = String(created._id);

    await Promise.all([
      this.gameSettingService.create(userId, DefaultGameSetting),
      this.leaderBoardService.createUserLeaderBoards(userId),
      this.rewardProgressService.create({ userId }),
      this.achievementProgressService.createUserAchievements(userId),
    ]);

    await this.invalidateCaches(userId);

    return { message: 'User created successfully', userId };
  }

  async updateById(id: string, dto: UpdateUserDto) {
    const userId = id.trim();
    await this.userRepo.findById(userId);

    const updated = await this.userRepo.update(userId, dto);
    await this.invalidateCaches(userId);

    return {
      message: 'User updated successfully',
      data: await this.toFullDocument(updated),
    };
  }

  async deleteById(id: string) {
    const userId = id.trim();
    await this.findById(userId);

    await this.updateById(userId, {
      accStatus: UserAccStatus.DELETED,
    });

    return { message: 'User deleted successfully' };
  }

  async getUserLiveStatus(userId: string) {
    if (!isObjectIdOrHexString(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const [user, socketId] = await Promise.all([
      this.userRepo.findById(userId, { liveStatus: 1 }),
      this.redisService.hget(`sessions:${userId}`, 'socket_id'),
    ]);

    if (!user) {
      throw new NotFoundException('User do not found!');
    }

    return {
      socket_id: socketId,
      live_status: user.liveStatus,
    };
  }

  async getUserFcmToken(id: string): Promise<string | null> {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid user id!');
    }

    const user = await this.userRepo.findById(id, { fcmToken: 1 });

    if (!user) {
      throw new NotFoundException('User do not found!');
    }

    return user.fcmToken ?? null;
  }

  private async toFullDocument(
    user: MongoEntity<User> & { rankText?: string },
  ): Promise<UserFullDoc> {
    const rankText =
      user.rankText ??
      (await this.getRankText(user.rank, Language.ENGLISH));

    return {
      id: String(user._id),
      fcmToken: user.fcmToken ?? null,
      firstName: user.firstName ?? null,
      lastName: user.lastName ?? null,
      picture: user.picture ?? null,
      avatarId: user.avatarId ?? 0,
      liveStatus: user.liveStatus,
      accStatus: user.accStatus,
      primaryPlatform: user.primaryPlatform ?? null,
      totalCoins: user.totalCoins ?? 0,
      totalTickets: user.totalTickets ?? 0,
      totalXp: user.totalXp ?? 0,
      totalDriftScore: user.totalDriftScore ?? 0,
      rank: user.rank,
      rankText,
      level: user.level ?? 1,
      levelTarget: user.levelTarget ?? 0,
      tutorialProgress: user.tutorialProgress ?? 0,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  private async toEnglishDocument(
    user: MongoEntity<User>,
  ): Promise<UserDoc> {
    const rankText = await this.getRankText(user.rank, Language.ENGLISH);

    return {
      id: String(user._id),
      firstName: user.firstName ?? null,
      lastName: user.lastName ?? null,
      picture: user.picture ?? null,
      avatarId: user.avatarId ?? 0,
      liveStatus: user.liveStatus,
      accStatus: user.accStatus,
      primaryPlatform: user.primaryPlatform ?? null,
      totalCoins: user.totalCoins ?? 0,
      totalTickets: user.totalTickets ?? 0,
      totalXp: user.totalXp ?? 0,
      totalDriftScore: user.totalDriftScore ?? 0,
      rank: user.rank,
      rankText,
      level: user.level ?? 1,
      tutorialProgress: user.tutorialProgress ?? 0,
      createdAt: user.createdAt,
    };
  }

  private async getRankText(
    rank: number,
    lang: Language,
  ): Promise<string> {
    const playerRank = await this.playerRankService.findByRank(rank, lang);
    return playerRank.displayName ?? '';
  }

  private async invalidateCaches(userId: string): Promise<void> {
    await Promise.all([
      this.redisService.delPattern(`userData:${userId}:*`),
      this.redisService.delPattern(`userData:${userId}:full:*`),
    ]);
  }
}
