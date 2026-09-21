import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { CreateUserDto, UpdateUserDto } from './dto/create-user.dto';
import {
  User,
  UserDocument,
  UserLiveStatus,
  UserRole,
} from './schemas/user.schema';
import {
  FindByIdFullUserType,
  FriendProfileField,
  UserDocType,
  UserWithEqpInvDocType,
} from './types/user.type';
import { UserRepository } from './repositories/user.repository';
import {
  parseUserFieldQuery,
  pickUserFields,
  UnknownUserFieldError,
} from './user.fields';
import { isObjectIdOrHexString, isValidObjectId, Types } from 'mongoose';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import {
  DefaultGameSetting,
  Language,
} from '../game-setting/schemas/game-setting.schema';
import { FriendReqService } from '../friend-req/friend-req.service';
import { RewardProgressService } from '../daily-reward/reward-progress.service';
import { AchievementProgressService } from '../achievement-progress/achievement-progress.service';
import { LevelProgressService } from '../level-progress/level-progress.service';
import { LevelProgressPopUp } from '../level-progress/types/level-progress.type';
import { ScoreboardLevelSnapshot } from '../score-config/types/score-config.types';
import { PlayerlevelService } from '../playerlevel/playerlevel.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { DeleteAccReqService } from '../delete-acc-req/delete-acc-req.service';
import { FeedbackService } from '../feedback/feedback.service';
import { GameOpenService } from '../game-open/game-open.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { RankProgressService } from '../rank-progress/rank-progress.service';
import { PlayerRankStateService } from '../player-rank-state/player-rank-state.service';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { UpdateUserByClientDto } from './dto/updateUserByClient.dto';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import { AssetDataService, assetRefKey } from '../assetData/assetData.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { CarConfigService } from '../car-config/car-config.service';
import { SocketService } from '../socket/socket.service';
import { AuthService } from '../auth/auth.service';
import { MissionBoardService } from '../mission/mission-board.service';
import { MissionProgressService } from '../mission-progress/mission-progress.service';
import { randomInt } from 'node:crypto';

@Injectable()
export class UserService {
  constructor(
    private readonly userRepo: UserRepository,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettingService: GameSettingService,
    @Inject(forwardRef(() => LeaderboardService))
    private readonly leaderBoardService: LeaderboardService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendReqService: FriendReqService,
    @Inject(forwardRef(() => RewardProgressService))
    private readonly rewardProgressService: RewardProgressService,
    @Inject(forwardRef(() => AchievementProgressService))
    private readonly achmtProgressService: AchievementProgressService,
    @Inject(forwardRef(() => LevelProgressService))
    private readonly levelProgressService: LevelProgressService,
    @Inject(forwardRef(() => PlayerlevelService))
    private readonly playerLevelService: PlayerlevelService,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly playerInvService: PlayerInventoryService,
    @Inject(forwardRef(() => PlayerRankService))
    private readonly playerRankService: PlayerRankService,
    @Inject(forwardRef(() => DeleteAccReqService))
    private readonly delAccReqService: DeleteAccReqService,
    @Inject(forwardRef(() => FeedbackService))
    private readonly feedbackService: FeedbackService,
    @Inject(forwardRef(() => GameOpenService))
    private readonly gameOpenService: GameOpenService,
    @Inject(forwardRef(() => MatchPlayerDataService))
    private readonly matchPlayerDataService: MatchPlayerDataService,
    @Inject(forwardRef(() => RankProgressService))
    private readonly rankProgressService: RankProgressService,
    @Inject(forwardRef(() => PlayerRankStateService))
    private readonly playerRankStateService: PlayerRankStateService,
    @Inject(forwardRef(() => RecentPlayerService))
    private readonly recentPlayerService: RecentPlayerService,
    @Inject(forwardRef(() => GameDataTrxnService))
    private readonly gameDataTrxnService: GameDataTrxnService,
    @Inject(forwardRef(() => UserAuthProviderService))
    private readonly userAuthProviderService: UserAuthProviderService,
    @Inject(forwardRef(() => AssetDataService))
    private readonly assetDataService: AssetDataService,
    @Inject(forwardRef(() => CarConfigService))
    private readonly carConfigService: CarConfigService,
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
    @Inject(forwardRef(() => AuthService))
    private readonly authService: AuthService,
    @Inject(forwardRef(() => MissionBoardService))
    private readonly missionBoardService: MissionBoardService,
    private readonly missionProgressService: MissionProgressService,
  ) {}

  /** Normalizes mongoose docs to plain objects for Redis JSON storage. */
  private toCacheDoc(doc: any) {
    if (!doc) return doc;
    if (typeof doc.toObject === 'function') {
      return doc.toObject({ depopulate: true });
    }
    return doc;
  }

  /** Updates canonical Redis user and invalidates derived full/client cache keys. */
  private async writeThroughCanonicalUser(id: string, doc: any) {
    const cacheDoc = this.toCacheDoc(doc);
    await Promise.all([
      this.redisService.set(`userData:${id}:canonical`, cacheDoc),
      this.redisService.del(`userData:${id}:full:lang:${Language.ENGLISH}`),
      this.redisService.del(`userData:${id}:full:lang:${Language.ARABIC}`),
      this.redisService.del(`userData:${id}:user:lang:${Language.ENGLISH}`),
      this.redisService.del(`userData:${id}:user:lang:${Language.ARABIC}`),
    ]);
  }

  /** Removes all Redis keys for a user's cached profile variants. */
  private async deleteUserCaches(userId: string) {
    await Promise.all([
      this.redisService.del(`userData:${userId}:canonical`),
      this.redisService.delLangKeys(`userData:${userId}:full`),
      this.redisService.delLangKeys(`userData:${userId}:user`),
    ]);
  }

  /** Mongo + rank label load with canonical/full Redis caching (admin hidden unless all). */
  async findByIdFullDoc(
    id: string,
    all: boolean = false,
    lang?: Language,
    projection?: MongoProjection,
  ): Promise<FindByIdFullUserType> {
    try {
      const userLang =
        lang !== undefined
          ? lang
          : await this.gameSettingService.getUserLang(id);

      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `userData:${id}:full:lang:${userLang}`,
        );

        if (getDataFromRedis) {
          const data: MongoEntity<User> & { rankText: string } =
            JSON.parse(getDataFromRedis);

          if (data.role === UserRole.ADMIN) {
            throw new NotFoundException('User do not found!');
          }

          return data;
        }
      }

      let findUser: MongoEntity<User> | null = null;

      if (!projection) {
        const canonical = await this.redisService.get(
          `userData:${id}:canonical`,
        );
        if (canonical) {
          const cachedUser: MongoEntity<User> = JSON.parse(canonical);
          // Repo hides admins unless all=true; skip stale/wrong canonical for clients
          if (cachedUser.role !== UserRole.ADMIN || all) {
            findUser = cachedUser;
          }
        }
      }

      if (!findUser) {
        findUser = await this.userRepo.findById(id, all, projection);
      }

      if (!findUser) {
        console.log('User do not found!', id);
        throw new NotFoundException('User do not found!');
      }

      const playerRankData = findUser?.rank
        ? await this.playerRankService.findByRank(findUser.rank, userLang)
        : undefined;

      const data: MongoEntity<User> & { rankText: string } = {
        ...findUser,
        rankText: playerRankData?.displayName ? playerRankData.displayName : '',
      };

      if (!projection) {
        await Promise.all([
          this.redisService.set(`userData:${id}:canonical`, findUser),
          this.redisService.set(`userData:${id}:full:lang:${userLang}`, data),
        ]);
      }

      return data;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Lightweight user fetch preferring canonical Redis, else repo lean query. */
  async findLeanById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<User> | null> {
    try {
      if (!projection) {
        const canonical = await this.redisService.get(
          `userData:${id}:canonical`,
        );
        if (canonical) {
          return JSON.parse(canonical);
        }
      }

      return this.userRepo.findById(id, false, projection);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Client-shaped user DTO with optional field subset and per-lang Redis cache. */
  async findById(
    id: string,
    all: boolean = false,
    lang?: Language,
    fields?: string,
    projection?: MongoProjection,
  ): Promise<{ data: UserDocType } | null> {
    try {
      let requested: Set<string> | null;
      try {
        requested = parseUserFieldQuery(fields);
      } catch (error) {
        if (error instanceof UnknownUserFieldError) {
          throw new BadRequestException(error.message);
        }
        throw error;
      }

      const userLang =
        lang !== undefined
          ? lang
          : await this.gameSettingService.getUserLang(id);

      const cacheKey = `userData:${id}:user:lang:${userLang}`;

      if (!projection) {
        const getDataFromRedis = await this.redisService.get(cacheKey);

        if (getDataFromRedis) {
          const full: UserDocType = JSON.parse(getDataFromRedis);

          return {
            data: requested ? pickUserFields(full, requested) : full,
          };
        }
      }

      const findUser = await this.findByIdFullDoc(
        id,
        all,
        userLang,
        projection,
      );

      if (!findUser) {
        return null;
      }

      const currLevel = await this.playerLevelService.getPlayerLevelInfo(
        findUser.level,
      );

      const xpFillImage_Percentage =
        (findUser.totalXp - currLevel.requiredXp) /
        (findUser.levelTarget - currLevel.requiredXp);

      let data: UserDocType = {
        id: findUser.playerId,
        first_name: findUser.firstName,
        last_name: findUser.lastName,
        picture: findUser.picture,
        totalCoins: findUser.totalCoins,
        totalTickets: findUser.totalTickets,
        totalRc: findUser.totalRc ?? 0,
        totalRg: findUser.totalRg ?? 0,
        totalXp: findUser.totalXp,
        totalDriftScore: findUser.totalDriftScore,
        rank_text: findUser.rankText,
        rank_id: findUser.rank,
        level: findUser.level,
        level_target: findUser.levelTarget,
        currentBase_XP: currLevel.requiredXp,
        xpFillImage_Percentage: Math.round(xpFillImage_Percentage * 100) / 100,
        tutorial_progress: findUser.tutorialProgress,
        live_status: findUser.liveStatus,
      };

      data = removeUndefined(data) as UserDocType;

      if (!projection) {
        await this.redisService.set(cacheKey, data);
      }

      return {
        data: requested ? pickUserFields(data, requested) : data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Looks up user entity by public playerId via repository. */
  async findUserByPlayerId(
    playerId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<User> | null> {
    try {
      return this.userRepo.findUserByPlayerId(playerId, projection);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Returns the 10-digit playerId for a Mongo user _id. */
  async getPlayerIdByUserId(userId: string): Promise<string | null> {
    try {
      const user = await this.userRepo.findById(userId, true, { playerId: 1 });
      return user?.playerId ?? null;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Single-user social/profile card including equipped inventory cosmetics. */
  async getUserWithEqpInventory(
    userId: string,
    lang: Language = Language.ENGLISH,
  ): Promise<UserWithEqpInvDocType | null> {
    try {
      const NoTitleRes = {
        20: this.localService.translateByI18('common.NO_TITLE', lang),
      };

      let findUser: FindByIdFullUserType;
      try {
        findUser = await this.findByIdFullDoc(userId, true, lang);
      } catch (error) {
        if (error instanceof NotFoundException) {
          return null;
        }
        throw error;
      }

      const userInventory =
        await this.playerInvService.findByUserIdMongoDoc(userId);

      const catalogRefs = [
        userInventory?.eqpTitle != null
          ? {
              assetType: AssetType.PLAYER_TITLE,
              assetId: userInventory.eqpTitle,
            }
          : null,
      ].filter((ref): ref is { assetType: AssetType; assetId: number } =>
        Boolean(ref),
      );

      const catalog = await this.assetDataService.fetchAssets(
        catalogRefs,
        lang,
      );

      const assetName = (assetType: AssetType, assetId: number) =>
        catalog.get(assetRefKey(assetType, assetId))?.assetName ?? '';

      return {
        id: findUser.playerId,
        first_name: findUser.firstName,
        last_name: findUser.lastName,
        equipped_avatarFrame: userInventory?.eqpAvatarFrame ?? 0,
        equipped_nameFrame: userInventory?.eqpNameFrame ?? 0,
        equipped_title:
          userInventory?.eqpTitle != null
            ? {
                [userInventory.eqpTitle]: assetName(
                  AssetType.PLAYER_TITLE,
                  userInventory.eqpTitle,
                ),
              }
            : NoTitleRes,
        rank_text: findUser.rankText,
        rank_id: findUser.rank,
        level: findUser.level,
        picture: findUser.picture,
        avatar_id: userInventory?.eqpAvatar ?? 0,
        live_status: findUser.liveStatus,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Batch profile cards for many user ids preserving input order. */
  async getUsersWithEqpInventory(
    userIds: string[],
    lang: Language = Language.ENGLISH,
  ): Promise<UserWithEqpInvDocType[]> {
    if (userIds.length === 0) return [];

    const users = await this.userRepo.findByIds(userIds, true);
    const uniqueRanks = [...new Set(users.map((user) => user.rank))];

    const [inventories, rankEntries] = await Promise.all([
      this.playerInvService.findEquippedByUserIds(userIds, lang),
      Promise.all(
        uniqueRanks.map(
          async (rank) =>
            [
              rank,
              await this.playerRankService.findByRank(rank, lang),
            ] as const,
        ),
      ),
    ]);

    const userById = new Map(users.map((user) => [String(user._id), user]));
    const rankById = new Map(rankEntries);
    const noTitle = {
      20: this.localService.translateByI18('common.NO_TITLE', lang),
    };

    return userIds.flatMap((userId) => {
      const user = userById.get(userId);
      if (!user) return [];

      const inventory = inventories.get(userId);
      const equippedTitle = inventory?.eqpTitle;

      return [
        {
          id: user.playerId,
          first_name: user.firstName,
          last_name: user.lastName,
          equipped_avatarFrame: inventory?.eqpAvatarFrame ?? 0,
          equipped_nameFrame: inventory?.eqpNameFrame ?? 0,
          equipped_title: equippedTitle
            ? { [equippedTitle.assetId]: equippedTitle.assetName as string }
            : noTitle,
          rank_text: rankById.get(user.rank)?.displayName ?? '',
          rank_id: user.rank,
          level: user.level,
          picture: user.picture,
          avatar_id: inventory?.eqpAvatar ?? 0,
          live_status: user.liveStatus,
        },
      ];
    });
  }

  /** Pass-through list of all non-admin users from the repository. */
  async findAll(projection?: MongoProjection): Promise<MongoEntity<User>[]> {
    try {
      const findUsers = await this.userRepo.findAll(projection);

      return findUsers;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Search hits enriched with equipped inventory for the caller's language. */
  async search(
    user_id: string,
    text: string,
    limit: number = 100,
    page: number = 1,
  ) {
    try {
      if (!limit || !page || page < 1) {
        limit = 100;
        page = 1;
      }

      const [userLang, findUsers] = await Promise.all([
        this.gameSettingService.getUserLang(user_id),
        this.userRepo.search(user_id, text, limit, page, {
          _id: 1,
        }),
      ]);

      if (!findUsers.data || findUsers.data.length < 1) {
        return { data: [], total: 0, page, limit };
      }

      const userIds = findUsers.data.map((usr) => String(usr._id));
      const data = await this.getUsersWithEqpInventory(userIds, userLang);

      return {
        data,
        total: findUsers.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Delegates display-name uniqueness check to the repository. */
  async existsByFirstName(firstName: string): Promise<boolean> {
    try {
      return await this.userRepo.existsByFirstName(firstName);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Returns existing user's _id when playerId is already assigned. */
  async existsByPlayerId(playerId: string): Promise<{
    _id: Types.ObjectId;
  } | null> {
    try {
      return this.userRepo.existsByPlayerId(playerId);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Creates user with unique playerId and seeds default game modules for new accounts. */
  async create(createUserDto: CreateUserDto): Promise<UserDocument> {
    try {
      let created: UserDocument | null = null;

      for (let attempt = 0; attempt < 10; attempt++) {
        const playerId = randomInt(0, 10_000_000_000)
          .toString()
          .padStart(10, '0');

        try {
          created = await this.userRepo.create({
            ...createUserDto,
            playerId,
          });

          break;
        } catch (error: any) {
          if (error?.code === 11000 && error?.keyPattern?.playerId) {
            continue;
          }

          throw error;
        }
      }

      if (created === null) {
        throw new Error('Unable to generate unique player ID');
      }

      // const created = await this.userRepo.create(createUserDto);

      await Promise.all([
        // create user default Game settings
        this.gameSettingService.create(created.id, DefaultGameSetting),

        // create user default leaderboards
        this.leaderBoardService.createUserLeaderBoards(created.id),

        // create user default daily-reward-progress
        this.rewardProgressService.create({ userId: created.id }),

        //Create user deafult achievement progress
        this.achmtProgressService.createUserAchievements(created.id),

        // create user default mission-progress (active season, all missions @ 0)
        this.missionBoardService.ensureForUser(created.id),

        //create player default inventory
        this.playerInvService.create(created.id),

        // seasonal RankXP ladder state (temp season 1)
        this.playerRankStateService.ensureForUser(created.id),
      ]);

      await this.writeThroughCanonicalUser(created.id, created);

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Updates user, refreshes caches, may run level-up when totalXp is set absolutely. */
  async updateById(
    id: string,
    updateUserDto: UpdateUserDto,
    levelPopUpOut?: { data?: Partial<LevelProgressPopUp> },
  ): Promise<UserDocument> {
    try {
      let updated = await this.userRepo.update(id, updateUserDto);

      if (!updated) {
        throw new InternalServerErrorException(
          'Error occured while updating user!',
        );
      }

      // Write-through canonical user doc; invalidate derived localized responses
      await this.writeThroughCanonicalUser(id, updated);

      this.emitFriendSnapshotFields(
        id,
        this.friendFieldsFromUserUpdate(updateUserDto),
      );

      // Absolute $set of totalXp (admin/profile) may still need a level check.
      if (updateUserDto.totalXp !== undefined && updateUserDto.totalXp > 0) {
        const levelResult =
          await this.levelProgressService.applyLevelUpsFromUser(updated);

        if (levelResult?.user) {
          if (levelPopUpOut && levelResult.levelPopUp) {
            levelPopUpOut.data = levelResult.levelPopUp;
          }
          await this.writeThroughCanonicalUser(id, levelResult.user);
          return levelResult.user;
        }
      }

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Atomic wallet $inc (+ optional liveStatus $set). Does not trigger level-up.
   */
  async incrementWallet(
    id: string,
    inc: {
      totalXp?: number;
      totalCoins?: number;
      totalDriftScore?: number;
    },
    set?: { liveStatus?: UserLiveStatus },
  ): Promise<UserDocument> {
    const updated = await this.userRepo.incrementWallet(
      id,
      removeUndefined(inc),
      set,
    );

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating user wallet!',
      );
    }

    await this.writeThroughCanonicalUser(id, updated);
    return updated;
  }

  /** Whether the user is an admin account (`role: ADMIN`). */
  async isAdmin(userId: string): Promise<boolean> {
    return this.userRepo.isAdmin(userId);
  }

  /** RC/RG balances for wallet UI and internal debit/credit flows. */
  async getWalletBalances(userId: string): Promise<{
    totalRc: number;
    totalRg: number;
    totalCoins: number;
    totalTickets: number;
  }> {
    // const user = await this.findLeanById(userId, {
    //   totalRc: 1,
    //   totalRg: 1,
    //   totalCoins: 1,
    //   totalTickets: 1,
    // });

    const user = await this.findByIdFullDoc(userId, true);

    if (!user) {
      throw new NotFoundException('User do not found!');
    }

    return {
      totalRc: user.totalRc ?? 0,
      totalRg: user.totalRg ?? 0,
      totalCoins: user.totalCoins ?? 0,
      totalTickets: user.totalTickets ?? 0,
    };
  }

  /**
   * Atomic RC/RG adjustment with user cache invalidation.
   * Returns null when debit would overdraw or user is missing.
   */
  async adjustWalletCurrency(
    userId: string,
    currency: 'RC' | 'RG',
    delta: number,
  ): Promise<{ balanceBefore: number; balanceAfter: number } | null> {
    const result = await this.userRepo.adjustWalletBalance(
      userId,
      currency,
      delta,
    );

    if (!result) {
      return null;
    }

    const updated = await this.userRepo.findById(userId);
    await this.writeThroughCanonicalUser(userId, updated);
    return result;
  }

  /** Pre-match XP bar snapshot for scoreboard (before wallet / level-up). */
  async getScoreboardLevelSnapshot(
    userId: string,
  ): Promise<ScoreboardLevelSnapshot> {
    const user = await this.findLeanById(userId, {
      level: 1,
      totalXp: 1,
      levelTarget: 1,
    });

    if (!user?.level || user.totalXp === undefined || !user.levelTarget) {
      throw new NotFoundException('User do not found!');
    }

    const currLevel = await this.playerLevelService.getPlayerLevelInfo(
      user.level,
    );
    const xpFillImage_Percentage =
      user.levelTarget > currLevel.requiredXp
        ? (user.totalXp - currLevel.requiredXp) /
          (user.levelTarget - currLevel.requiredXp)
        : 0;

    return {
      level: user.level,
      current_xp: user.totalXp,
      level_target: user.levelTarget,
      currentBase_XP: currLevel.requiredXp,
      xpFillImage_Percentage: Math.round(xpFillImage_Percentage * 100) / 100,
    };
  }

  /**
   * Match settle wallet path: $inc totals, $set liveStatus, then level-up only
   * when post-increment XP crossed levelTarget. Never $set totalXp.
   */
  async applyMatchWalletInc(
    id: string,
    inc: {
      totalXp?: number;
      totalCoins?: number;
      totalDriftScore?: number;
    },
    set?: { liveStatus?: UserLiveStatus },
  ): Promise<Partial<LevelProgressPopUp> | undefined> {
    const user = await this.incrementWallet(id, inc, set);

    if (set?.liveStatus !== undefined) {
      this.emitFriendSnapshotFields(id, ['live_status']);
    }

    if (!inc.totalXp || user.totalXp < user.levelTarget) {
      return undefined;
    }

    const levelResult =
      await this.levelProgressService.applyLevelUpsFromUser(user);

    return levelResult?.levelPopUp;
  }

  /** Monotonic level bump with cache write-through and friend snapshot notify. */
  async setLevelIfHigher(
    id: string,
    level: number,
    levelTarget: number,
  ): Promise<UserDocument | null> {
    const updated = await this.userRepo.setLevelIfHigher(
      id,
      level,
      levelTarget,
    );

    if (!updated) {
      return null;
    }

    await this.writeThroughCanonicalUser(id, updated);
    this.emitFriendSnapshotFields(id, ['level']);
    return updated;
  }

  /** Sets online/offline live status via wallet update path and notifies friends. */
  async setLiveStatus(id: string, liveStatus: UserLiveStatus): Promise<void> {
    await this.incrementWallet(id, {}, { liveStatus });
    this.emitFriendSnapshotFields(id, ['live_status']);
  }

  /** Client PATCH handler returning message plus full UserDocType including providers. */
  async updateUserProfile(id: string, updateUserDto: UpdateUserByClientDto) {
    try {
      const [userLang, updated, providers] = await Promise.all([
        this.gameSettingService.getUserLang(id),
        this.updateById(id, updateUserDto),
        this.authService.getUserProviderTypes(id),
      ]);

      const [currLevel, playerRankData] = await Promise.all([
        this.playerLevelService.getPlayerLevelInfo(updated.level),
        this.playerRankService.findByRank(updated.rank, userLang),
      ]);

      const xpFillImage_Percentage =
        (updated.totalXp - currLevel.requiredXp) /
        (updated.levelTarget - currLevel.requiredXp);

      let data: UserDocType = {
        id: updated.playerId,
        first_name: updated.firstName,
        last_name: updated.lastName,
        picture: updated.picture,
        totalCoins: updated.totalCoins,
        totalTickets: updated.totalTickets,
        totalRc: updated.totalRc ?? 0,
        totalRg: updated.totalRg ?? 0,
        totalXp: updated.totalXp,
        totalDriftScore: updated.totalDriftScore,
        rank_text: playerRankData?.displayName as string,
        rank_id: updated.rank,
        level: updated.level,
        level_target: updated.levelTarget,
        currentBase_XP: currLevel.requiredXp,
        xpFillImage_Percentage: Math.round(xpFillImage_Percentage * 100) / 100,
        tutorial_progress: updated.tutorialProgress,
        live_status: updated.liveStatus,
        providers,
      };

      return {
        message: 'User updated successfully',
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Map user writes onto friend-snapshot field names (profile + level/rank only). */
  private friendFieldsFromUserUpdate(
    updateUserDto: UpdateUserDto | UpdateUserByClientDto,
  ): FriendProfileField[] {
    const fields: FriendProfileField[] = [];

    if (updateUserDto.firstName !== undefined) {
      fields.push('first_name');
    }

    if (updateUserDto.lastName !== undefined) {
      fields.push('last_name');
    }

    if (updateUserDto.picture !== undefined) {
      fields.push('picture');
    }

    if (
      'level' in updateUserDto &&
      (updateUserDto as UpdateUserDto).level !== undefined
    ) {
      fields.push('level');
    }

    if (
      'rank' in updateUserDto &&
      (updateUserDto as UpdateUserDto).rank !== undefined
    ) {
      fields.push('rank_id', 'rank_text');
    }

    return fields;
  }

  /** Fire-and-forget socket notify when friend-visible profile fields change. */
  private emitFriendSnapshotFields(
    userId: string,
    fields: FriendProfileField[],
  ): void {
    if (fields.length === 0) return;

    void this.socketService
      .emitFriendProfileChanged(userId, fields)
      .catch((error) =>
        console.log('Failed to notify friends of profile change', error),
      );
  }

  /** Creates a delayed account-deletion job instead of immediate hard delete. */
  async deleteById(id: string) {
    try {
      //created delete account request
      await this.delAccReqService.create({
        userId: String(id),
        requestedAt: new Date(Date.now()),
        // deleteAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        deleteAt: new Date(Date.now() + 30 * 1000),
      });

      return {
        message: 'Account deletion request created successfully!!',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  // ===============> Be careful with this once delete one user all data gone for permenently from all collection!!! <===============
  /** Irreversible purge of user row and all related module data plus Redis caches. */
  async deleteUserAllData(user_id: string) {
    try {
      // User data must be deleted from All Modules:
      await Promise.all([
        // achievement-progress
        this.achmtProgressService.deleteByUserId(user_id),
        // console.log('achievement-progress DELETED');

        // feedback-user
        this.feedbackService.deleteByUserId(user_id),
        // console.log('feedback-user DELETED');

        // friend-req
        this.friendReqService.deleteByUserId(user_id),
        // console.log('friend-req DELETED');

        // gameOpenLog
        this.gameOpenService.deleteByUserId(user_id),
        // console.log('gameOpenLog DELTED');

        // leaderboard
        this.leaderBoardService.deleteByUserId(user_id),
        // console.log('leaderboard DELETED');

        //level-progress
        this.levelProgressService.deleteByUserId(user_id),
        // console.log('level-progress DELTED');

        // match-player-data
        this.matchPlayerDataService.deleteByUserId(user_id),
        // console.log('match-player-data DELETED');

        // rank-progress
        this.rankProgressService.deleteByUserId(user_id),
        // console.log('rank-progress DELETED');

        // player-rank-state
        this.playerRankStateService.deleteByUserId(user_id),

        // recent-players
        this.recentPlayerService.deleteByUserId(user_id),
        // console.log('recent-players DELETED');

        //reward-progress
        this.rewardProgressService.deleteByUserId(user_id),
        // console.log('reward-progress DELETED');

        // mission-progress
        this.missionProgressService.deleteByUserId(user_id),

        // reward-transaction
        this.gameDataTrxnService.deleteByUserId(user_id),
        // console.log('reward-transaction DELETED');

        // player-inventory
        this.playerInvService.deleteByUserId(user_id),
        // console.log('player-inventory DELETED');

        // car-configs
        this.carConfigService.deleteByUserId(user_id),

        //gameSetting
        this.gameSettingService.deleteByUserId(user_id),
        // console.log('gameSetting DELETED');

        // user auth providers
        this.userAuthProviderService.deleteByUserId(user_id),

        // Delete user
        this.userRepo.delete(user_id),
      ]);

      //remove data from redis
      await this.deleteUserCaches(user_id);

      console.log('========> User all data deleted successfully!!<========');

      return { ok: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Loads push notification token for a valid user _id. */
  async getUserFcmToken(id: string): Promise<string | null> {
    try {
      if (!isObjectIdOrHexString(id)) {
        throw new BadRequestException('Invalid user id!');
      }

      const findUser = await this.userRepo.findById(id);

      if (!findUser) {
        console.log('User do not found!', id);
        throw new NotFoundException('User do not found!');
      }

      return findUser.fcmToken ?? null;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Collects all stored FCM tokens (broadcast / admin tooling). */
  async findAllFcmToken(): Promise<{ data: string[] }> {
    try {
      const findUserTockens = await this.findAll({ fcmToken: 1 });

      return { data: findUserTockens.map((usr) => usr.fcmToken) };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
