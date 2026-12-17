import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  levelForXp,
  levelProgress,
  levelTargetFor,
  MAX_TOTAL_LXP,
} from '../playerlevel/level-curve';
import { CreateUserDto, UpdateUserDto } from './dto/create-user.dto';
import {
  User,
  UserAccStatus,
  UserDocument,
  UserLiveStatus,
  UserRole,
  isStaffRole,
} from './schemas/user.schema';
import {
  FindByIdFullUserType,
  FriendProfileField,
  UserDocType,
  UserWithEqpInvDocType,
} from './types/user.type';
import { UserRepository } from './repositories/user.repository';
import { UserNameHistoryRepository } from './repositories/user-name-history.repository';
import {
  parseUserFieldQuery,
  pickUserFields,
  UnknownUserFieldError,
} from './user.fields';
import { ClientSession, Types } from 'mongoose';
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
import { ACCOUNT_DELETION_GRACE_MS } from '../delete-acc-req/delete-acc-req.constants';
import { FeedbackService } from '../feedback/feedback.service';
import { GameOpenService } from '../game-open/game-open.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { RankProgressService } from '../rank-progress/rank-progress.service';
import { PlayerRankStateService } from '../player-rank-state/player-rank-state.service';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { PlayerBlockService } from '../player-block/player-block.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { UpdateUserByClientDto } from './dto/updateUserByClient.dto';
import { linkPromptState, LinkPromptState } from './link-prompt';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import { AssetDataService, assetRefKey } from '../assetData/assetData.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { CarConfigService } from '../car-config/car-config.service';
import { SocketService } from '../socket/socket.service';
import { AuthService } from '../auth/auth.service';
import { MissionBoardService } from '../mission/mission-board.service';
import { MissionProgressService } from '../mission-progress/mission-progress.service';
import { randomInt } from 'node:crypto';
import { userSearchPaging } from './user-search-paging';
import { InboxService } from '../inbox/inbox.service';
import { NotifService } from '../notif/notif.service';
import { PlaySessionService } from '../play-session/play-session.service';
import { WalletService } from '../wallet/wallet.service';
import {
  AccountPurgeContext,
  AccountPurgeHookId,
  AccountPurgeRegistry,
} from '../account-purge/account-purge.registry';
import { RemoteConfigService } from '../config/config.service';
import { isSelectableMode, resolveSelectedMode } from '../config/selected-mode';
import { availabilityOf, MODE_UNAVAILABLE } from '../config/mode-gate.service';
import { pickText } from '../config/keys/localized-text';
import { GameModeCode } from '../gamemode/types/game-mode-code';
import {
  frameOrStarter,
  photoOrStarter,
} from '@/modules/catalog/starter-identity';

/** Recently renamed ↺ / "<old> is now <new>" window (Profile #19, Friend #36). */
export const RECENT_RENAME_MS = 7 * 24 * 60 * 60 * 1000;

/** Named purge steps for resume-on-retry account deletion. */
export const USER_PURGE_STEPS = [
  'achievement-progress',
  'feedback',
  'friend-req',
  'game-open',
  'leaderboard',
  'level-progress',
  'match-player-data',
  'rank-progress',
  'player-rank-state',
  'recent-players',
  'player-blocks',
  'reward-progress',
  'mission-progress',
  'game-data-trxn',
  'player-inventory',
  'car-config',
  'game-setting',
  'inbox',
  'notif',
  'play-sessions',
  'daily-counters',
  'lobby-popups',
  'training-bests',
  'matchmaking',
  'achievement-trxn',
  'mission-trxn',
  'data-exports',
  'name-history',
  'match-history',
  'crew',
  'battle-pass',
  'live-events',
  'reward-grant',
  'store',
  'plates',
  'rename-cards',
  'analytics',
  'profile-views',
  'user-auth-provider',
  'leaderboard-unhide',
  'user',
  'redis-cache',
] as const;

export type UserPurgeStepId = (typeof USER_PURGE_STEPS)[number];

export type UserPurgeResult = {
  completedSteps: string[];
  done: boolean;
  failedStep?: string;
  error?: string;
};

@Injectable()
export class UserService {
  private readonly logger = new Logger(UserService.name);

  constructor(
    private readonly userRepo: UserRepository,
    private readonly nameHistoryRepo: UserNameHistoryRepository,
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
    private readonly playerBlockService: PlayerBlockService,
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
    @Inject(forwardRef(() => InboxService))
    private readonly inboxService: InboxService,
    @Inject(forwardRef(() => NotifService))
    private readonly notifService: NotifService,
    @Inject(forwardRef(() => PlaySessionService))
    private readonly playSessionService: PlaySessionService,
    @Inject(forwardRef(() => WalletService))
    private readonly walletService: WalletService,
    // Steps owned by modules that must not be imported here (import loop).
    private readonly purgeRegistry: AccountPurgeRegistry,
    private readonly remoteConfig: RemoteConfigService,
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

  /**
   * Client lookups must not use cached ADMIN / non-ACTIVE users.
   * Returns true when the cache entry should be ignored (and preferably purged).
   */
  private isCachedUserHiddenFromClients(
    user: { role?: UserRole; accStatus?: UserAccStatus },
    all: boolean,
  ): boolean {
    if (all) {
      return false;
    }
    if (isStaffRole(user.role)) {
      return true;
    }
    if (
      user.accStatus !== undefined &&
      user.accStatus !== UserAccStatus.ACTIVE
    ) {
      return true;
    }
    return false;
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

          if (this.isCachedUserHiddenFromClients(data, all)) {
            await this.deleteUserCaches(id);
          } else {
            return data;
          }
        }
      }

      let findUser: MongoEntity<User> | null = null;

      if (!projection) {
        const canonical = await this.redisService.get(
          `userData:${id}:canonical`,
        );
        if (canonical) {
          const cachedUser: MongoEntity<User> = JSON.parse(canonical);
          if (this.isCachedUserHiddenFromClients(cachedUser, all)) {
            await this.deleteUserCaches(id);
          } else {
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

      // Defense in depth if Mongo was read with all=true by mistake path
      if (this.isCachedUserHiddenFromClients(findUser, all)) {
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
          const cachedUser: MongoEntity<User> = JSON.parse(canonical);
          if (this.isCachedUserHiddenFromClients(cachedUser, false)) {
            await this.deleteUserCaches(id);
          } else {
            return cachedUser;
          }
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
          const full = await this.withSelectedMode(
            JSON.parse(getDataFromRedis) as UserDocType,
          );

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

      const providers = await this.authService.getUserProviderTypes(id);
      const lvl = levelProgress(findUser.level, findUser.totalXp);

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
        currentBase_XP: lvl.currentBaseXp,
        xpFillImage_Percentage: lvl.fill,
        is_max_level: lvl.isMaxLevel,
        tutorial_progress: findUser.tutorialProgress,
        live_status: findUser.liveStatus,
        ...linkPromptState(
          providers,
          findUser.completedMatches,
          findUser.linkPromptDismissedAt,
        ),
        // Cached as stored; resolved against Lobby Config on every read.
        selected_mode: (findUser.selectedMode ?? undefined) as
          GameModeCode | undefined,
      };

      data = removeUndefined(data) as UserDocType;

      if (!projection) {
        await this.redisService.set(cacheKey, data);
      }

      data = await this.withSelectedMode(data);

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

  /** Player by public id in any status, so suspended Captains are found too. */
  findPlayerByPlayerId(
    playerId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<User> | null> {
    return this.userRepo.findPlayerByPlayerId(playerId, projection);
  }

  /** Account status, admin ban marker and staff role (any account). */
  findBlockState(userId: string) {
    return this.userRepo.findBlockState(userId);
  }

  /**
   * Rule 17 ban: BLOCKED + OFFLINE, legacy `bannedAt` cleared. The cached
   * profile goes too, so the next sign-in reads BLOCKED and gets APP-12.
   */
  async blockForSuspension(userId: string): Promise<boolean> {
    const blocked = await this.userRepo.blockForSuspension(userId);
    if (blocked) await this.deleteUserCaches(userId);
    return blocked;
  }

  /**
   * BF34a NEW-11 Unblock: clears a legacy `bannedAt` and the cached profile,
   * so `accStatus` alone decides the account again.
   */
  async clearLegacyBan(userId: string): Promise<boolean> {
    const cleared = await this.userRepo.clearLegacyBan(userId);
    if (cleared) await this.deleteUserCaches(userId);
    return cleared;
  }

  /** First names of staff accounts by _id. */
  findStaffNames(ids: string[]): Promise<Map<string, string>> {
    return this.userRepo.findStaffNames(ids);
  }

  /** Exact, case-insensitive Username lookup for friend search (M10). */
  async findActiveByUsername(
    name: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<User> | null> {
    return this.userRepo.findActiveByUsername(name, projection);
  }

  /** Player accounts (staff excluded). */
  async countPlayers(): Promise<number> {
    return this.userRepo.countPlayers();
  }

  /** Account status including blocked users. Null when the id is missing. */
  async findAccStatusById(id: string): Promise<UserAccStatus | null> {
    if (!id || !Types.ObjectId.isValid(id)) return null;

    const user = await this.userRepo.findById(id, true, { accStatus: 1 });
    if (!user) return null;

    return user.accStatus ?? UserAccStatus.ACTIVE;
  }

  /**
   * Public playerId lookup that includes blocked accounts.
   * Null when no player uses that id.
   */
  async findStatusByPlayerId(
    playerId: string,
  ): Promise<{ id: string; accStatus: UserAccStatus } | null> {
    const user = await this.userRepo.findStatusByPlayerId(playerId);
    if (!user?._id) return null;

    return {
      id: String(user._id),
      accStatus: user.accStatus ?? UserAccStatus.ACTIVE,
    };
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

  /**
   * Single-user social/profile card including equipped inventory cosmetics.
   * Same builder as the batch cards (M09: one profile card path).
   */
  async getUserWithEqpInventory(
    userId: string,
    lang: Language = Language.ENGLISH,
  ): Promise<UserWithEqpInvDocType | null> {
    const cards = await this.getProfilesByMongoUserId([userId], lang);
    return cards.get(userId) ?? null;
  }

  /** Display names for crew directory rows. Skips missing users. */
  async findFirstNamesByIds(userIds: string[]): Promise<Map<string, string>> {
    if (userIds.length === 0) return new Map();

    const users = await this.userRepo.findByIds(userIds, true, {
      firstName: 1,
    });

    return new Map(users.map((user) => [String(user._id), user.firstName]));
  }

  /** First and last name for crew invite rows. Skips missing users. */
  async findFullNamesByIds(userIds: string[]): Promise<Map<string, string>> {
    if (userIds.length === 0) return new Map();

    const users = await this.userRepo.findByIds(userIds, true, {
      firstName: 1,
      lastName: 1,
    });

    return new Map(
      users.map((user) => [
        String(user._id),
        [user.firstName, user.lastName]
          .filter((part) => part?.trim())
          .join(' '),
      ]),
    );
  }

  /** Mongo id to public player id and live status. Skips missing users. */
  async findIdentityByIds(
    userIds: string[],
  ): Promise<
    { userId: string; playerId: string; liveStatus: UserLiveStatus }[]
  > {
    if (userIds.length === 0) return [];

    const users = await this.userRepo.findByIds(userIds, true, {
      playerId: 1,
      liveStatus: 1,
    });

    return users.map((user) => ({
      userId: String(user._id),
      playerId: user.playerId,
      liveStatus: user.liveStatus,
    }));
  }

  /** Batch profile cards for many user ids preserving input order. */
  async getUsersWithEqpInventory(
    userIds: string[],
    lang: Language = Language.ENGLISH,
  ): Promise<UserWithEqpInvDocType[]> {
    const byUser = await this.getProfilesByMongoUserId(userIds, lang);
    return userIds.flatMap((userId) => {
      const profile = byUser.get(userId);
      return profile ? [profile] : [];
    });
  }

  /**
   * Profile cards keyed by Mongo user id.
   * Reads each player's canonical user cache and inventory cache, then Mongo
   * only for ids those caches do not have.
   */
  async getProfilesByMongoUserId(
    userIds: string[],
    lang: Language = Language.ENGLISH,
  ): Promise<Map<string, UserWithEqpInvDocType>> {
    if (userIds.length === 0) return new Map();

    const [userRaw, inventoryRaw] = await Promise.all([
      this.redisService.mget(userIds.map((id) => `userData:${id}:canonical`)),
      this.redisService.mget(
        userIds.map((id) => `playerInventoryData:user:mongo:${id}`),
      ),
    ]);

    const users = new Map<string, MongoEntity<User>>();
    const inventories = new Map<
      string,
      {
        eqpAvatar?: number | null;
        eqpAvatarFrame?: number | null;
        eqpNameFrame?: number | null;
        eqpTitle?: number | null;
      }
    >();
    const userMisses: string[] = [];
    const inventoryMisses: string[] = [];

    userIds.forEach((userId, index) => {
      const user = this.parseCachedUser(userRaw[index]);
      if (user?.playerId) users.set(userId, user);
      else userMisses.push(userId);

      const inventory = this.parseCachedInventory(inventoryRaw[index]);
      if (inventory) inventories.set(userId, inventory);
      else inventoryMisses.push(userId);
    });

    if (userMisses.length) {
      const loaded = await this.userRepo.findByIds(userMisses, true);
      await Promise.all(
        loaded.map(async (user) => {
          const userId = String(user._id);
          users.set(userId, user);
          await this.redisService.set(`userData:${userId}:canonical`, user);
        }),
      );
    }

    if (inventoryMisses.length) {
      const loaded = await Promise.all(
        inventoryMisses.map(async (userId) => {
          try {
            return await this.playerInvService.findByUserIdMongoDoc(userId);
          } catch {
            return null;
          }
        }),
      );
      for (const inventory of loaded) {
        if (!inventory?.userId) continue;
        inventories.set(String(inventory.userId), inventory);
      }
    }

    const titleIds = [
      ...new Set(
        [...inventories.values()]
          .map((inventory) => inventory.eqpTitle)
          .filter((assetId): assetId is number => assetId != null),
      ),
    ];
    const ranks = [...new Set([...users.values()].map((user) => user.rank))];

    const [catalog, rankEntries] = await Promise.all([
      titleIds.length
        ? this.assetDataService.fetchFullDocs(
            titleIds.map((assetId) => ({
              assetType: AssetType.PLAYER_TITLE,
              assetId,
            })),
          )
        : Promise.resolve(new Map()),
      Promise.all(
        ranks.map(
          async (rank) =>
            [
              rank,
              await this.playerRankService.findByRank(rank, lang),
            ] as const,
        ),
      ),
    ]);

    const rankById = new Map(rankEntries);
    const noTitle = {
      20: this.localService.translateByI18('common.NO_TITLE', lang),
    };
    const profiles = new Map<string, UserWithEqpInvDocType>();

    for (const userId of userIds) {
      const user = users.get(userId);
      if (!user?.playerId) continue;

      const inventory = inventories.get(userId);
      const titleId = inventory?.eqpTitle;
      const titleDoc =
        titleId != null
          ? catalog.get(assetRefKey(AssetType.PLAYER_TITLE, titleId))
          : undefined;
      const titleName = titleDoc?.assetName
        ? ((titleDoc.assetName as unknown as Record<string, string>)[lang] ??
          (titleDoc.assetName as unknown as Record<string, string>).en ??
          '')
        : '';

      profiles.set(userId, {
        id: user.playerId,
        first_name: user.firstName,
        last_name: user.lastName,
        equipped_avatarFrame: inventory?.eqpAvatarFrame ?? 0,
        equipped_nameFrame: inventory?.eqpNameFrame ?? 0,
        equipped_title: titleId != null ? { [titleId]: titleName } : noTitle,
        rank_text: rankById.get(user.rank)?.displayName ?? '',
        rank_id: user.rank,
        level: user.level,
        picture: user.picture,
        avatar_id: inventory?.eqpAvatar ?? 0,
        live_status: user.liveStatus,
        // BF10: UI 2 ids (friend cards), -1 = none; BF35: photo / frame never empty (PHO-S01 / PFR-S01)
        photo_id: photoOrStarter(inventory?.eqpAvatar),
        photo_frame_id: frameOrStarter(inventory?.eqpAvatarFrame),
        name_frame_id: inventory?.eqpNameFrame ?? -1,
      });
    }

    return profiles;
  }

  private parseCachedUser(raw: string | null): MongoEntity<User> | null {
    if (!raw) return null;
    try {
      return JSON.parse(raw) as MongoEntity<User>;
    } catch {
      return null;
    }
  }

  private parseCachedInventory(raw: string | null): {
    eqpAvatar?: number | null;
    eqpAvatarFrame?: number | null;
    eqpNameFrame?: number | null;
    eqpTitle?: number | null;
    userId?: unknown;
  } | null {
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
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

  /**
   * Search hits enriched with equipped inventory for the caller's language.
   * Truncates query text to 32 chars (no error).
   */
  async search(
    user_id: string,
    text: string,
    limit: number = 100,
    page: number = 1,
  ) {
    try {
      ({ limit, page } = userSearchPaging(limit, page));

      const searchText = String(text ?? '')
        .trim()
        .slice(0, 32);

      if (!searchText) {
        return { data: [], total: 0, page, limit };
      }

      const [userLang, findUsers] = await Promise.all([
        this.gameSettingService.getUserLang(user_id),
        this.userRepo.search(user_id, searchText, limit, page, {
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

  /**
   * Username unavailable for a new account: someone has it now, or it is an
   * old name kept in the name history (AU-R17, AU-R18).
   */
  async isUsernameTaken(name: string): Promise<boolean> {
    const [current, reserved] = await Promise.all([
      this.userRepo.existsByFirstName(name),
      this.nameHistoryRepo.isReserved(name),
    ]);
    return current || reserved;
  }

  /**
   * Username held now by another player (ignoring case), or kept in another
   * player's name history; this player's own old names stay theirs (AU-R17, AU-R18).
   */
  async isUsernameTakenBy(name: string, userId: string): Promise<boolean> {
    const [owner, reserved] = await Promise.all([
      this.userRepo.findIdByUsername(name),
      this.nameHistoryRepo.isReserved(name, userId),
    ]);
    return (owner !== null && owner !== userId) || reserved;
  }

  /**
   * A rename with a Rename Card (ProfileService checks the rules): the old
   * Username goes to the name history (reserved to this player, and the row
   * that uses the card), then the new one is set. Returns the client payload.
   */
  async renameUser(id: string, oldName: string | null, newName: string) {
    return this.changeName(id, oldName, newName);
  }

  /**
   * M21 · Remove Username (Customer Support #9, ADM-18b): the offensive name
   * is kept as `removed` (no card used, never back in My names, blocked for
   * everyone) and the given new name is set.
   */
  async removeUsername(id: string, oldName: string | null, newName: string) {
    return this.changeName(id, oldName, newName, 'removed');
  }

  /**
   * Writes the name history row, then the new name. When the name write fails
   * (e.g. the unique Username index, M21) the history row is taken back, so
   * no card is used for a rename that didn't happen.
   */
  private async changeName(
    id: string,
    oldName: string | null,
    newName: string,
    kind?: 'switch' | 'removed',
  ) {
    const rowId = await this.nameHistoryRepo.record(
      id,
      oldName ?? '',
      new Date(),
      kind,
    );
    try {
      return await this.updateUserProfile(id, { firstName: newName }, true);
    } catch (error) {
      await this.nameHistoryRepo.remove(rowId).catch(() => undefined);
      throw error;
    }
  }

  /** Renames this player made (old Usernames kept in the name history). */
  async countRenames(userId: string): Promise<number> {
    return this.nameHistoryRepo.countByUser(userId);
  }

  /**
   * A free My names switch (Auth #23; ProfileService checks the rules): the
   * name being left is kept (kind `switch`, no card used), then the saved
   * name becomes active.
   */
  async switchUsername(id: string, oldName: string | null, newName: string) {
    return this.changeName(id, oldName, newName, 'switch');
  }

  /** Name history rows, newest first (My names; M16 INV-07). */
  async nameHistory(userId: string) {
    return this.nameHistoryRepo.recent(userId);
  }

  /**
   * Recently renamed (Profile #19, Friend #36; M21): per player, the name
   * left in the last 7 days and when; players with no change are left out.
   */
  async recentRenames(
    userIds: string[],
    now: Date,
  ): Promise<Map<string, { previous: string; at: string }>> {
    const since = new Date(now.getTime() - RECENT_RENAME_MS);
    const rows = await this.nameHistoryRepo.latestChanges(userIds, since);
    const out = new Map<string, { previous: string; at: string }>();
    for (const [id, r] of rows) {
      out.set(id, { previous: r.name, at: r.changedAt.toISOString() });
    }
    return out;
  }

  /** Last free My names switch, or null (Auth #23 cooldown). */
  async lastNameSwitchAt(userId: string): Promise<Date | null> {
    return this.nameHistoryRepo.lastSwitchAt(userId);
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

      try {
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

          // seasonal RankXP ladder state (skipped when no season is current)
          this.playerRankStateService.ensureForCurrentSeason(created.id),
        ]);
      } catch (seedError) {
        this.logger.error(
          `User create seed failed for ${created.id}; compensating with purge`,
          seedError instanceof Error ? seedError.stack : seedError,
        );
        try {
          const purge = await this.deleteUserAllData(String(created.id), [], {
            wipe: true,
          });
          if (!purge.done) {
            this.logger.warn(
              `Compensate purge incomplete for ${created.id} step=${purge.failedStep}: ${purge.error}`,
            );
          }
        } catch (purgeError) {
          this.logger.error(
            `Compensate purge failed for ${created.id}`,
            purgeError instanceof Error ? purgeError.stack : purgeError,
          );
        }
        throw seedError;
      }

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
      // LXP stops at Level 50 (M08 B3).
      if (
        updateUserDto.totalXp !== undefined &&
        updateUserDto.totalXp > MAX_TOTAL_LXP
      ) {
        updateUserDto = { ...updateUserDto, totalXp: MAX_TOTAL_LXP };
      }
      const updated = await this.userRepo.update(id, updateUserDto);

      if (!updated) {
        throw new InternalServerErrorException(
          'Error occured while updating user!',
        );
      }

      // Write-through canonical user doc; invalidate derived localized responses
      await this.writeThroughCanonicalUser(id, updated);

      if (
        updateUserDto.accStatus !== undefined ||
        updateUserDto.role !== undefined
      ) {
        // M26d: a QA test account stays off the boards (Customer Support #21).
        const eligible =
          !isStaffRole(updated.role) &&
          updated.isTestAccount !== true &&
          updated.accStatus === UserAccStatus.ACTIVE;
        await this.leaderBoardService.setEligibleForUser(id, eligible);
      }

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
   * totalXp clamps at the Level 50 total. Coins are refused: currency moves
   * only through the ledger (M08); the legacy settle's coins are dropped
   * until G01 pays match RC through `WalletService.grant`.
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
    const { totalCoins, ...rest } = inc;
    if (totalCoins) {
      this.logger.error(
        `CURRENCY_OUTSIDE_LEDGER refused user=${id} totalCoins=${totalCoins}`,
      );
    }
    const updated = await this.userRepo.incrementWallet(
      id,
      removeUndefined(rest),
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

  /** Whether the user holds any of the given staff roles. */
  async hasAnyRole(userId: string, roles: UserRole[]): Promise<boolean> {
    return this.userRepo.hasAnyRole(userId, roles);
  }

  /** Staff role of the user (ADMIN, LIVE_OPS, DESIGN), or null for players. */
  async getStaffRole(userId: string): Promise<UserRole | null> {
    return this.userRepo.findStaffRole(userId);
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
    currency: 'RC' | 'RG' | 'LXP',
    delta: number,
    session?: ClientSession,
    opts: { allowNegative?: boolean } = {},
  ): Promise<{ balanceBefore: number; balanceAfter: number } | null> {
    const result = await this.userRepo.adjustWalletBalance(
      userId,
      currency,
      delta,
      session,
      opts,
    );

    if (!result) {
      return null;
    }

    // Inside a transaction the caller refreshes the cache after commit.
    if (!session) {
      await this.syncCanonicalUserCache(userId);
    }
    return result;
  }

  /**
   * Level-ups after an LXP ledger grant has committed. Claims level and
   * levelTarget only; totalXp was already moved by the ledger projection.
   */
  async applyLevelUpsAfterXpGrant(userId: string): Promise<void> {
    const user = await this.userRepo.findById(userId);
    if (!user || user.totalXp < user.levelTarget) return;
    await this.levelProgressService.applyLevelUpsFromUser(user);
  }

  /** Re-reads the user and writes the canonical Redis copy (e.g. after a wallet transaction commits). */
  async syncCanonicalUserCache(userId: string): Promise<void> {
    const updated = await this.userRepo.findById(userId);
    await this.writeThroughCanonicalUser(userId, updated);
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

    const lvl = levelProgress(user.level, user.totalXp);

    return {
      level: user.level,
      current_xp: user.totalXp,
      level_target: user.levelTarget,
      currentBase_XP: lvl.currentBaseXp,
      xpFillImage_Percentage: lvl.fill,
      is_max_level: lvl.isMaxLevel,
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

  /**
   * Counts a finished match once per matchId (Module_Plan M02 A1).
   * Returns false when this matchId was already counted.
   */
  async recordCompletedMatch(
    id: string,
    matchId: string,
    outcome?: string | null,
  ): Promise<boolean> {
    const updated = await this.userRepo.recordCompletedMatch(id, matchId);
    // M19: the server settle also passes the outcome (the LOB-06 card shows
    // only after a win); the legacy client-settle path passes none.
    const last =
      outcome !== undefined
        ? await this.userRepo.setLastMatch(id, {
            matchId,
            outcome,
            at: new Date(),
          })
        : null;
    const doc = last ?? updated;
    if (doc) await this.writeThroughCanonicalUser(id, doc);
    return !!updated;
  }

  /** Marks the guest link prompt (APP-11) as shown, so it shows once. Idempotent. */
  async dismissLinkPrompt(id: string): Promise<{ data: LinkPromptState }> {
    const updated = await this.userRepo.markLinkPromptDismissed(id);
    if (updated) {
      await this.writeThroughCanonicalUser(id, updated);
    }

    const [user, providers] = await Promise.all([
      updated ?? this.userRepo.findById(id, false, { completedMatches: 1 }),
      this.authService.getUserProviderTypes(id),
    ]);
    if (!user) {
      throw new NotFoundException('User do not found!');
    }

    // Shown is final: the flag is set (or was already set) at this point.
    return {
      data: linkPromptState(providers, user.completedMatches, new Date()),
    };
  }

  /**
   * LC-R28: the Lobby card mode for a stored choice. Drift Duel when the
   * Captain never picked one or the admin has locked / hidden it (LC-R3).
   */
  async resolveSelectedMode(
    stored: string | null | undefined,
  ): Promise<GameModeCode> {
    return resolveSelectedMode(stored, await this.remoteConfig.get('lobby'));
  }

  /** Replaces the stored `selected_mode` of a client view with the resolved one. */
  private async withSelectedMode(view: UserDocType): Promise<UserDocType> {
    return {
      ...view,
      selected_mode: await this.resolveSelectedMode(view.selected_mode),
    };
  }

  /**
   * PLY-01 SELECT (LC-R26): saves the mode for the Lobby card. Only a live,
   * selectable mode is accepted; a locked / hidden one gets 409
   * MODE_UNAVAILABLE with the admin message (no change stored).
   */
  async setSelectedMode(
    id: string,
    mode: GameModeCode,
  ): Promise<{ data: { selected_mode: GameModeCode } }> {
    const lobby = await this.remoteConfig.get('lobby');
    if (!isSelectableMode(mode, lobby)) {
      const lang = await this.gameSettingService.getUserLang(id);
      throw new ConflictException({
        statusCode: 409,
        code: MODE_UNAVAILABLE,
        mode,
        message:
          pickText(availabilityOf(mode, lobby).message, lang) ??
          this.localService.translateByI18('common.ModeUnavailable', lang),
      });
    }

    const updated = await this.userRepo.setSelectedMode(id, mode);
    if (!updated) {
      throw new NotFoundException('User do not found!');
    }
    await this.writeThroughCanonicalUser(id, updated);

    return { data: { selected_mode: mode } };
  }

  /** Drops cached profile payloads after a provider link/unlink changes `accountLinked`. */
  async invalidateProfileCaches(id: string): Promise<void> {
    await this.deleteUserCaches(id);
  }

  /**
   * BF16 (Maulik §83 #1): saves the Captain's Play store country when it
   * changed (cache write-through). True when it was written.
   */
  async setStoreCountry(id: string, country: string): Promise<boolean> {
    const updated = await this.userRepo.setStoreCountry(id, country);
    if (!updated) return false;
    await this.writeThroughCanonicalUser(id, updated);
    return true;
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

  /**
   * BF69 (Anti-Cheat #12): the level after LXP was taken back, worked out from
   * the LXP that is left. Level rewards already paid stay. Safe to repeat.
   */
  async lowerLevelToXp(userId: string): Promise<void> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const user = await this.userRepo.findById(userId);
      if (!user) return;
      const totalXp = user.totalXp ?? 0;
      const level = levelForXp(totalXp);
      if ((user.level ?? 1) <= level) return;
      const updated = await this.userRepo.lowerLevel(
        userId,
        totalXp,
        level,
        levelTargetFor(level),
      );
      if (updated) {
        await this.writeThroughCanonicalUser(userId, updated);
        this.emitFriendSnapshotFields(userId, ['level']);
        return;
      }
    }
    throw new ConflictException('Level keeps changing, try again');
  }

  /**
   * Socket connect and login may only raise OFFLINE to ONLINE.
   * A player already in a room or match keeps that status.
   */
  async markOnlineIfOffline(id: string): Promise<boolean> {
    const updated = await this.userRepo.setLiveStatusIfOffline(id);
    if (!updated) return false;

    await this.writeThroughCanonicalUser(id, updated);
    this.emitFriendSnapshotFields(id, ['live_status']);
    return true;
  }

  /** Sets online/offline live status via wallet update path and notifies friends. */
  async setLiveStatus(id: string, liveStatus: UserLiveStatus): Promise<void> {
    await this.incrementWallet(id, {}, { liveStatus });
    this.emitFriendSnapshotFields(id, ['live_status']);
  }

  /**
   * Client PATCH handler returning message plus full UserDocType including providers.
   * The Username changes only with a Rename Card (`POST /profile/rename`,
   * Authentication #17): here an unchanged name is ignored, a new one refused.
   */
  async updateUserProfile(
    id: string,
    updateUserDto: UpdateUserByClientDto,
    rename = false,
  ) {
    if (!rename && updateUserDto.firstName !== undefined) {
      const { firstName, ...rest } = updateUserDto;
      const current = await this.userRepo.findById(id, false, { firstName: 1 });
      if (current && firstName.trim() !== current.firstName) {
        throw new ConflictException({
          code: 'RENAME_CARD_REQUIRED',
          message: 'Use a Rename Card to change your username.',
        });
      }
      updateUserDto = rest;
    }
    try {
      const [userLang, updated, providers] = await Promise.all([
        this.gameSettingService.getUserLang(id),
        this.updateById(id, updateUserDto),
        this.authService.getUserProviderTypes(id),
      ]);

      const playerRankData = await this.playerRankService.findByRank(
        updated.rank,
        userLang,
      );
      const lvl = levelProgress(updated.level, updated.totalXp);

      const data: UserDocType = {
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
        currentBase_XP: lvl.currentBaseXp,
        xpFillImage_Percentage: lvl.fill,
        is_max_level: lvl.isMaxLevel,
        tutorial_progress: updated.tutorialProgress,
        live_status: updated.liveStatus,
        providers,
      };

      return {
        message: this.localService.translateByI18(
          'common.UserUpdatedSuccessfully',
          userLang,
        ),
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

    if ('level' in updateUserDto && updateUserDto.level !== undefined) {
      fields.push('level');
    }

    if ('rank' in updateUserDto && updateUserDto.rank !== undefined) {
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

  /**
   * Schedules account deletion after the 30-day grace (Legal #3); signing
   * back in within it cancels the request (AuthService.getUserAccDelReq).
   * The request also signs the Captain out (session + sockets), so the only
   * way back in is a fresh sign-in, which cancels it: a Captain who kept
   * playing on the old session would otherwise be purged mid-play.
   */
  async deleteById(id: string) {
    try {
      const requestedAt = new Date(Date.now());
      await this.delAccReqService.create({
        userId: String(id),
        requestedAt,
        deleteAt: new Date(requestedAt.getTime() + ACCOUNT_DELETION_GRACE_MS),
      });

      const userLang = await this.gameSettingService.getUserLang(id);
      await this.signOutForDeletion(String(id));

      return {
        message: this.localService.translateByI18(
          'common.AccountDeletionRequestCreated',
          userLang,
        ),
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Ends the session and sockets after a deletion request. Best effort: the
   * request is already stored, so a failure here is logged, not thrown.
   */
  private async signOutForDeletion(userId: string): Promise<void> {
    try {
      await this.authService.revokeSession(userId);
    } catch (error) {
      this.logger.warn(
        `deleteById revokeSession failed for ${userId}: ${String(error)}`,
      );
    }
    try {
      await this.socketService.disconnectByUserId(userId);
    } catch (error) {
      this.logger.warn(
        `deleteById disconnect failed for ${userId}: ${String(error)}`,
      );
    }
  }

  // ===============> Be careful with this once delete one user all data gone for permenently from all collection!!! <===============

  /**
   * Cron pre-purge: revoke session / sockets, then soft-block.
   * Idempotent — safe on retry when user is already blocked or gone.
   */
  async prepareUserForPurge(userId: string): Promise<void> {
    try {
      await this.authService.revokeSession(userId);
    } catch (error) {
      this.logger.warn(
        `prepareUserForPurge revokeSession failed for ${userId}: ${error}`,
      );
    }

    try {
      await this.socketService.disconnectByUserId(userId);
    } catch (error) {
      this.logger.warn(
        `prepareUserForPurge disconnect failed for ${userId}: ${error}`,
      );
    }

    try {
      const existing = await this.userRepo.findById(userId, true);
      if (!existing) {
        return;
      }
      if (existing.accStatus === UserAccStatus.BLOCKED) {
        return;
      }
      // Blocking hides the board rows until the purge's `leaderboard-unhide`,
      // which runs after the account row is deleted.
      await this.updateById(userId, {
        accStatus: UserAccStatus.BLOCKED,
        liveStatus: UserLiveStatus.OFFLINE,
      });
    } catch (error) {
      this.logger.warn(
        `prepareUserForPurge block failed for ${userId}: ${error}`,
      );
    }
  }

  /**
   * Account deletion, first attempt only (before `prepareUserForPurge` blocks
   * the account): should the board rows return as "Deleted Captain"? Not for
   * staff, not for a QA test account (M26d), and not for an account that is
   * already blocked (banned). Undefined when the account row is already gone.
   */
  async boardUnhideAtPurgeStart(userId: string): Promise<boolean | undefined> {
    const user = await this.userRepo.findById(userId, true, {
      role: 1,
      accStatus: 1,
      isTestAccount: 1,
    });
    if (!user) return undefined;
    return (
      !isStaffRole(user.role) &&
      user.isTestAccount !== true &&
      user.accStatus === UserAccStatus.ACTIVE
    );
  }

  /**
   * Irreversible purge of related module data + user row + Redis caches.
   * Skips steps in `completedSteps`; returns progress for cron resume.
   * Account deletion anonymises (Legal Rule 3): leaderboard, match rows and
   * the RC/RG ledger stay. `wipe` also deletes them, for accounts that never
   * finished sign-up (seed failure, sign-up race). `boardUnhide` is the
   * request's decision (`boardUnhideAtPurgeStart`); without it, non-staff
   * rows are shown again.
   */
  async deleteUserAllData(
    user_id: string,
    completedSteps: string[] = [],
    opts: { wipe?: boolean; boardUnhide?: boolean } = {},
  ): Promise<UserPurgeResult> {
    const done = new Set(completedSteps);
    const newlyCompleted = [...completedSteps];

    const mark = (id: UserPurgeStepId) => {
      if (!newlyCompleted.includes(id)) {
        newlyCompleted.push(id);
      }
      done.add(id);
    };

    // Legal Rule 3: leaderboard, match rows and the RC/RG ledger are kept on
    // account deletion (the step completes as a no-op); a wipe deletes them.
    const wipeOnly =
      (run: () => Promise<unknown>): (() => Promise<unknown>) =>
      () =>
        opts.wipe ? run() : Promise.resolve();

    let playerId: Promise<string | null> | undefined;
    const purgeCtx: AccountPurgeContext = {
      userId: user_id,
      playerId: () =>
        (playerId ??= this.userRepo
          .findById(user_id, true, { playerId: 1 })
          .then((u) => (u?.playerId ? String(u.playerId) : null))),
    };
    const hook = (id: AccountPurgeHookId) => ({
      id,
      run: () => this.purgeRegistry.run(id, purgeCtx),
    });

    const childSteps: { id: UserPurgeStepId; run: () => Promise<unknown> }[] = [
      {
        id: 'achievement-progress',
        run: () => this.achmtProgressService.deleteByUserId(user_id),
      },
      {
        id: 'feedback',
        run: () => this.feedbackService.deleteByUserId(user_id),
      },
      {
        id: 'friend-req',
        run: () => this.friendReqService.deleteByUserId(user_id),
      },
      {
        id: 'game-open',
        run: () => this.gameOpenService.deleteByUserId(user_id),
      },
      {
        id: 'leaderboard',
        run: wipeOnly(() => this.leaderBoardService.deleteByUserId(user_id)),
      },
      {
        id: 'level-progress',
        run: () => this.levelProgressService.deleteByUserId(user_id),
      },
      {
        id: 'match-player-data',
        run: wipeOnly(() =>
          this.matchPlayerDataService.deleteByUserId(user_id),
        ),
      },
      {
        id: 'rank-progress',
        run: () => this.rankProgressService.deleteByUserId(user_id),
      },
      {
        id: 'player-rank-state',
        run: () => this.playerRankStateService.deleteByUserId(user_id),
      },
      {
        id: 'recent-players',
        run: () => this.recentPlayerService.deleteByUserId(user_id),
      },
      {
        id: 'player-blocks',
        run: () => this.playerBlockService.deleteByUserId(user_id),
      },
      {
        id: 'reward-progress',
        run: () => this.rewardProgressService.deleteByUserId(user_id),
      },
      {
        id: 'mission-progress',
        run: () => this.missionProgressService.deleteByUserId(user_id),
      },
      {
        id: 'game-data-trxn',
        run: wipeOnly(() => this.gameDataTrxnService.deleteByUserId(user_id)),
      },
      {
        id: 'player-inventory',
        run: () => this.playerInvService.deleteByUserId(user_id),
      },
      {
        id: 'car-config',
        run: () => this.carConfigService.deleteByUserId(user_id),
      },
      {
        id: 'game-setting',
        run: () => this.gameSettingService.deleteByUserId(user_id),
      },
      {
        id: 'inbox',
        run: () => this.inboxService.deleteByUserId(user_id),
      },
      {
        // Device tokens, push preferences, send history (Compliance erasure).
        id: 'notif',
        run: () => this.notifService.deleteByUserId(user_id),
      },
      {
        // Win-streak sessions (Handoff #3); not history.
        id: 'play-sessions',
        run: () => this.playSessionService.deleteByUserId(user_id),
      },
      {
        // Daily cap counters only; the ledger and match records stay (Legal #3).
        id: 'daily-counters',
        run: () => this.walletService.deleteDailyCountersByUserId(user_id),
      },
      // Registered by their own modules (AccountPurgeRegistry).
      hook('lobby-popups'),
      hook('training-bests'),
      hook('matchmaking'),
      hook('achievement-trxn'),
      hook('mission-trxn'),
      hook('data-exports'),
      hook('match-history'),
      hook('crew'),
      hook('battle-pass'),
      hook('live-events'),
      hook('reward-grant'),
      // M17: wishlist, item views, Re-Drop votes, rentals (orders stay with the ledger).
      hook('store'),
      // M20: owned plates retired (registry owner link cleared; never resold).
      hook('plates'),
      // M21: Rename Card credits (packs, support, moderation).
      hook('rename-cards'),
      // M25: GA4 instance IDs + install attribution.
      hook('analytics'),
      // BF24: profile / garage views by and of this Captain.
      hook('profile-views'),
    ];

    const remainingChildren = childSteps.filter((s) => !done.has(s.id));
    if (remainingChildren.length > 0) {
      const results = await Promise.allSettled(
        remainingChildren.map((s) => s.run()),
      );

      let failedStep: string | undefined;
      let error: string | undefined;

      for (let i = 0; i < remainingChildren.length; i++) {
        const result = results[i];
        if (result.status === 'fulfilled') {
          mark(remainingChildren[i].id);
        } else {
          failedStep ??= remainingChildren[i].id;
          error ??=
            result.reason instanceof Error
              ? result.reason.message
              : String(result.reason);
        }
      }

      if (failedStep) {
        this.logger.warn(
          `deleteUserAllData partial failure user=${user_id} step=${failedStep}: ${error}`,
        );
        return {
          completedSteps: newlyCompleted,
          done: false,
          failedStep,
          error,
        };
      }
    }

    // Without the request's decision, read the role now: the `user` step
    // deletes the row before `leaderboard-unhide` runs. A row already gone
    // (deleted on an earlier attempt) keeps the board rows hidden.
    let boardUnhide = opts.boardUnhide;
    if (boardUnhide === undefined && !done.has('leaderboard-unhide')) {
      try {
        const user = await this.userRepo.findById(user_id, true, {
          role: 1,
          isTestAccount: 1,
        });
        boardUnhide =
          !!user && !isStaffRole(user.role) && user.isTestAccount !== true;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          completedSteps: newlyCompleted,
          done: false,
          failedStep: 'leaderboard-unhide',
          error: message,
        };
      }
    }

    const finalSteps: { id: UserPurgeStepId; run: () => Promise<unknown> }[] = [
      {
        id: 'user-auth-provider',
        run: () => this.userAuthProviderService.deleteByUserId(user_id),
      },
      {
        // Authentication Rule 18: the Username is released with its history.
        // Only after every child step, so old names are never claimable
        // while Match History still shows them.
        id: 'name-history',
        run: () => this.nameHistoryRepo.deleteByUserId(user_id),
      },
      {
        id: 'user',
        run: async () => {
          await this.userRepo.delete(user_id);
        },
      },
      {
        // Legal Rule 3: the rows stay on the board as "Deleted Captain". Shown
        // only once the account row is gone, so the real name never returns;
        // staff and banned accounts stay hidden.
        id: 'leaderboard-unhide',
        run: async () => {
          if (boardUnhide) {
            await this.leaderBoardService.setEligibleForUser(user_id, true);
          }
        },
      },
      {
        id: 'redis-cache',
        run: async () => {
          await this.deleteUserCaches(user_id);
          // Every other key holding the id (sessions, caches, locks, presence).
          await this.redisService.delPattern(`*${user_id}*`);
        },
      },
    ];

    for (const step of finalSteps) {
      if (done.has(step.id)) {
        continue;
      }
      try {
        await step.run();
        mark(step.id);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `deleteUserAllData failed user=${user_id} step=${step.id}: ${message}`,
        );
        return {
          completedSteps: newlyCompleted,
          done: false,
          failedStep: step.id,
          error: message,
        };
      }
    }

    this.logger.log(`User all data deleted successfully: ${user_id}`);
    return { completedSteps: newlyCompleted, done: true };
  }

  /** SET-14 data export hook (Legal Rule 2): the account row, any status. */
  exportAccount(userId: string): Promise<MongoEntity<User> | null> {
    return this.userRepo.findById(userId, true);
  }

  /** SET-14 data export hook (Legal Rule 2): this Captain's Username history. */
  exportNameHistory(userId: string): Promise<unknown[]> {
    return this.nameHistoryRepo.findForExport(userId);
  }
}
