import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { isObjectIdOrHexString, Error as MongooseError } from 'mongoose';
import { Language, MongoEntity } from '@/types/common.type';
import { AchievementProgressService } from '../achievement-progress/achievement-progress.service';
import { CarConfigService } from '../car-config/car-config.service';
import { RewardProgressService } from '../daily-reward/reward-progress.service';
import { DeleteAccReqService } from '../delete-acc-req/delete-acc-req.service';
import { FeedbackService } from '../feedback/feedback.service';
import { FriendReqService } from '../friend-req/friend-req.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { GameOpenService } from '../game-open/game-open.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { LevelProgressService } from '../level-progress/level-progress.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { RankProgressService } from '../rank-progress/rank-progress.service';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { RedisService } from '../redis/redis.service';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import { BanReason, CreateUserDto, UpdateUserDto } from './dto/create-user.dto';
import { UserRepository } from './repositories/user.repository';
import {
  isStaffRole,
  User,
  UserAccStatus,
  UserLiveStatus,
  UserRole,
} from './schemas/user.schema';
import {
  PushCountFilter,
  PushRecipient,
  UserBrief,
  UserDoc,
  UserFindAllResType,
  UserFullDoc,
  UserPayload,
} from './types/user.type';
import { randomInt } from 'node:crypto';
import { InboxService } from '../inbox/inbox.service';
import { MissionProgressService } from '../mission-progress/mission-progress.service';
import { PlayerRankStateService } from '../player-rank-state/player-rank-state.service';
import { SupportService } from '../support/support.service';
import { GameApiService } from '../game-api/game-api.service';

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
    @Inject(forwardRef(() => FeedbackService))
    private readonly feedbackService: FeedbackService,
    @Inject(forwardRef(() => GameOpenService))
    private readonly gameOpenService: GameOpenService,
    @Inject(forwardRef(() => MatchPlayerDataService))
    private readonly matchPlayerDataService: MatchPlayerDataService,
    @Inject(forwardRef(() => GameDataTrxnService))
    private readonly gameDataTrxnService: GameDataTrxnService,
    @Inject(forwardRef(() => UserAuthProviderService))
    private readonly userAuthProviderService: UserAuthProviderService,
    @Inject(forwardRef(() => DeleteAccReqService))
    private readonly deleteAccReqService: DeleteAccReqService,
    private readonly friendReqService: FriendReqService,
    private readonly levelProgressService: LevelProgressService,
    private readonly rankProgressService: RankProgressService,
    private readonly recentPlayerService: RecentPlayerService,
    private readonly playerInventoryService: PlayerInventoryService,
    private readonly carConfigService: CarConfigService,
    private readonly playerRankService: PlayerRankService,
    private readonly redisService: RedisService,
    private readonly inboxService: InboxService,
    private readonly missionProgressService: MissionProgressService,
    private readonly playerRankStateService: PlayerRankStateService,
    private readonly supportService: SupportService,
    private readonly gameApi: GameApiService,
  ) {}

  /** M21: a Username is unique ignoring case (`firstName_unique_ci`); 409 instead of a 500 from the index. */
  private async assertFirstNameFree(name: unknown, exceptId?: string) {
    if (typeof name !== 'string') return;
    if (await this.userRepo.isFirstNameTaken(name.trim(), exceptId)) {
      throw usernameTaken(name);
    }
  }

  private assertNotSelf(targetUserId: string, currentAdminId?: string) {
    if (currentAdminId && targetUserId === currentAdminId) {
      throw new ForbiddenException(
        'You cannot perform this action on your own account!',
      );
    }
  }

  /** Only ADMIN may create, change or delete staff accounts. */
  private async assertCanManage(targetUserId: string, actorRole?: UserRole) {
    if (actorRole === undefined || actorRole === UserRole.ADMIN) return;
    const target = await this.userRepo.findById(targetUserId);
    if (isStaffRole(target?.role)) {
      throw new ForbiddenException('Only an admin can manage staff accounts!');
    }
  }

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
      throwNotFoundException('User do not found!', userId);
    }

    return { data: await this.toFullDocument(user) };
  }

  /** True once any ADMIN account exists (gates admin self-signup). */
  async hasAdmin(): Promise<boolean> {
    return this.userRepo.hasAdmin();
  }

  async findByPlayerId(playerId: string): Promise<MongoEntity<User>> {
    const user = await this.userRepo.findByPlayerId(playerId.trim());
    if (!user) {
      throwNotFoundException('User not found.', playerId);
    }
    return user;
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
    excludeUserId?: string,
  ): Promise<UserFindAllResType> {
    const users = await this.userRepo.findAll(
      limit,
      page,
      all,
      undefined,
      excludeUserId,
    );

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
    excludeUserId?: string,
  ): Promise<UserFindAllResType> {
    const users = await this.userRepo.search(
      text.trim(),
      limit,
      page,
      undefined,
      excludeUserId,
    );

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

  async create(dto: CreateUserDto, actorRole?: UserRole) {
    if (
      dto.role != null &&
      actorRole !== undefined &&
      actorRole !== UserRole.ADMIN
    ) {
      throw new ForbiddenException('Only an admin can create staff accounts!');
    }
    await this.assertFirstNameFree(dto.firstName);

    let created: Awaited<ReturnType<UserRepository['create']>> | null = null;

    for (let attempt = 0; attempt < 10; attempt++) {
      const playerId = randomInt(0, 10_000_000_000)
        .toString()
        .padStart(10, '0');

      try {
        created = await this.userRepo.create({
          ...dto,
          playerId,
          accStatus: dto.accStatus ?? UserAccStatus.ACTIVE,
          ...(dto.accStatus === UserAccStatus.BLOCKED
            ? { bannedAt: new Date() }
            : {}),
        });
        break;
      } catch (error: any) {
        if (error?.code === 11000 && error?.keyPattern?.playerId) {
          continue;
        }
        // Taken between the check above and this write.
        if (isFirstNameDuplicate(error)) throw usernameTaken(dto.firstName);
        throw error;
      }
    }

    if (created === null) {
      throw new BadRequestException('Unable to generate unique player ID');
    }

    const userId = String(created._id);
    const isStaff = isStaffRole(dto.role);

    const sideEffects: Promise<unknown>[] = [
      this.gameSettingService.createDefaultForUser(userId),
    ];

    if (!isStaff) {
      sideEffects.push(
        this.leaderBoardService.createUserLeaderBoards(userId),
        this.rewardProgressService.create({ userId }),
        this.achievementProgressService.createUserAchievements(userId),
      );
    }

    // Wait for every seed, then purge the half-created user if any failed
    // (same compensation as DriftGame's user create).
    const results = await Promise.allSettled(sideEffects);
    const failed = results.find(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    if (failed) {
      await this.deleteById(userId).catch((purgeError: unknown) => {
        console.log(`User create purge failed for ${userId}`, purgeError);
      });
      if (failed.reason instanceof MongooseError.ValidationError) {
        throw new BadRequestException(
          `User could not be created: ${failed.reason.message}`,
        );
      }
      throw failed.reason;
    }

    await this.invalidateCaches(userId);

    return { message: 'User created successfully', userId };
  }

  async updateById(
    id: string,
    dto: UpdateUserDto,
    currentAdminId?: string,
    actorRole?: UserRole,
    authorization?: string,
  ) {
    const userId = id.trim();
    this.assertNotSelf(userId, currentAdminId);
    const target = await this.userRepo.findById(userId);
    await this.assertCanManage(userId, actorRole);
    // Before the ban below, so a taken name never leaves a half-applied edit.
    await this.assertFirstNameFree(dto.firstName, userId);

    const { ban_reason: banReason, ban_note: banNote, ...fields } = dto;
    const payload: UpdateUserDto & Pick<UserPayload, 'bannedAt'> = {
      ...fields,
    };
    let notice: string | null = null;
    if (dto.accStatus === UserAccStatus.BLOCKED) {
      if (isStaffRole(target?.role)) {
        // Staff deactivate (StaffService.setActive): a plain ban.
        payload.bannedAt = new Date();
      } else {
        notice = await this.banCaptain(
          userId,
          target,
          banReason,
          banNote,
          authorization,
        );
      }
    }
    if (dto.accStatus === UserAccStatus.ACTIVE) {
      if (isStaffRole(target?.role)) {
        // Staff reactivate (StaffService.setActive): lift the plain ban.
        payload.bannedAt = null;
      } else if (target?.accStatus !== UserAccStatus.ACTIVE) {
        // BF34a NEW-11: a Captain is unblocked only through DriftGame
        // (ADM-17b Unblock → POST /admin/support/players/:playerId/unblock),
        // which lifts the ban, clears `bannedAt`, caches and leaderboard
        // eligibility, and writes the audit row. No direct write here.
        throw new BadRequestException({
          code: 'UNBLOCK_VIA_GAME',
          message:
            'Unblock a Captain with Unblock on the player record (Player lookup).',
        });
      } else {
        // Already active: nothing to unblock.
        delete payload.accStatus;
      }
    }
    const isBlocking =
      payload.accStatus !== undefined &&
      payload.accStatus !== UserAccStatus.ACTIVE;

    if (isBlocking) {
      payload.liveStatus = UserLiveStatus.OFFLINE;
    }

    let updated: Awaited<ReturnType<UserRepository['update']>>;
    try {
      updated = await this.userRepo.update(userId, payload);
    } catch (error: unknown) {
      if (isFirstNameDuplicate(error)) throw usernameTaken(dto.firstName);
      throw error;
    }

    // Always clear userData caches after Mongo write so user backend never
    // serves a stale ACTIVE profile (especially right after block).
    await this.invalidateCaches(userId);

    if (isBlocking) {
      await this.redisService.del(`sessions:${userId}`);
    }

    if (dto.accStatus !== undefined) {
      await this.leaderBoardService.setEligibleForUser(
        userId,
        !isStaffRole(updated.role) &&
          updated.accStatus === UserAccStatus.ACTIVE,
      );
    }

    return {
      message: notice ?? 'User updated successfully',
      data: await this.toFullDocument(updated),
    };
  }

  /**
   * Users → Block on a Captain (Customer Support rule 17): DriftGame opens a
   * suspension case with no end date and the reason category, blocks the
   * account and ends the session, so the Captain gets APP-12 (appeal once,
   * Report a problem). Saving an already-suspended Captain changes nothing; a
   * legacy block (`bannedAt`, no case) stays as it is unless a reason is sent.
   */
  private async banCaptain(
    userId: string,
    target: MongoEntity<User> | null,
    reason: BanReason | undefined,
    note: string | undefined,
    authorization: string | undefined,
  ): Promise<string | null> {
    if (await this.supportService.activeSuspension(userId)) return null;
    if (target?.accStatus === UserAccStatus.BLOCKED && !reason) return null;
    if (!reason) {
      throw new BadRequestException(
        'Pick a reason category to block a Captain.',
      );
    }
    if (!target?.playerId) {
      throw new BadRequestException('This account has no player ID.');
    }
    const trimmed = note?.trim();
    const res = await this.gameApi.post<{ data?: { case_no?: string } }>(
      `/support/admin/players/${encodeURIComponent(target.playerId)}/ban`,
      authorization,
      { reason, ...(trimmed ? { note: trimmed } : {}) },
    );
    const caseNo = res?.data?.case_no;
    return (
      `Captain blocked permanently${caseNo ? ` (${caseNo})` : ''}. ` +
      'They see the suspension screen and can appeal once (Ban Appeals).'
    );
  }

  /**
   * Immediate hard delete (admin). Mirrors user-backend `deleteUserAllData`:
   * purge every user-owned collection, then the user document. Nothing left in DB.
   */
  async deleteById(id: string, currentAdminId?: string, actorRole?: UserRole) {
    const userId = id.trim();
    this.assertNotSelf(userId, currentAdminId);
    await this.findById(userId);
    await this.assertCanManage(userId, actorRole);

    // Related data first (some services assert user still exists).
    await Promise.all([
      this.achievementProgressService.deleteByUserId(userId),
      this.feedbackService.deleteByUserId(userId),
      this.friendReqService.deleteByUserId(userId),
      this.gameOpenService.deleteByUserId(userId),
      this.leaderBoardService.deleteByUserId(userId),
      this.levelProgressService.deleteByUserId(userId),
      this.matchPlayerDataService.deleteByUserId(userId),
      this.rankProgressService.deleteByUserId(userId),
      this.recentPlayerService.deleteByUserId(userId),
      this.rewardProgressService.deleteByUserId(userId),
      this.gameDataTrxnService.deleteByUserId(userId),
      this.playerInventoryService.deleteByUserId(userId),
      this.carConfigService.deleteByUserId(userId),
      this.gameSettingService.deleteByUserId(userId),
      this.userAuthProviderService.deleteByUserId(userId),
      this.deleteAccReqService.deleteByUserId(userId),
      // Also in DriftGame's account purge (UserService.deleteUserAllData).
      this.inboxService.deleteByUserId(userId),
      this.missionProgressService.deleteByUserId(userId),
      this.playerRankStateService.deleteByUserId(userId),
    ]);

    await this.userRepo.deleteById(userId);
    await this.invalidateCaches(userId);
    await this.redisService.del(`sessions:${userId}`);

    return { message: 'User deleted successfully' };
  }

  /**
   * ADM-17b "Delete account" (ADMIN only, temporary). Runs DriftGame's own
   * account-deletion flow instead of the admin hard delete above:
   *  1. sign-out now: the shared Redis session goes, so the next API call or
   *     token refresh fails;
   *  2. block now (accStatus BLOCKED, offline), so the player can't sign in
   *     again and cancel the request;
   *  3. a deletion request due now: DriftGame's job (every 60 s) disconnects
   *     the socket and runs `deleteUserAllData` (every module's purge hook,
   *     Legal Rule 3 keeps the leaderboard / match / ledger rows anonymised).
   * Players only: staff accounts go through Staff and roles.
   */
  async deletePlayerAccount(id: string, currentAdminId?: string) {
    const userId = id.trim();
    if (!isObjectIdOrHexString(userId)) {
      throw new BadRequestException('Invalid user id!');
    }
    this.assertNotSelf(userId, currentAdminId);

    const user = (await this.userRepo.findById(userId)) as
      | (MongoEntity<User> & { isTestAccount?: boolean })
      | null;
    if (!user) {
      throwNotFoundException('User not found!', userId);
    }
    if (isStaffRole(user.role)) {
      throw new BadRequestException(
        'This is a staff account. Remove staff in Staff and roles.',
      );
    }

    // Decided before the block below, the way DriftGame's
    // `boardUnhideAtPurgeStart` does: a banned (already blocked) Captain's or
    // a QA test account's board rows stay hidden.
    const boardUnhide =
      user.isTestAccount !== true && user.accStatus === UserAccStatus.ACTIVE;

    // 1. Sign-out (same `driftgame:sessions:<id>` key the game uses).
    await this.redisService.del(`sessions:${userId}`);
    // 2. Block.
    await this.userRepo.update(userId, {
      accStatus: UserAccStatus.BLOCKED,
      liveStatus: UserLiveStatus.OFFLINE,
    });
    await this.invalidateCaches(userId);
    // 3. Hand over to the game's deletion job.
    const request = await this.deleteAccReqService.queueImmediatePurge(
      userId,
      boardUnhide,
    );

    const who = user.playerId ? `Player ${user.playerId}` : 'The player';
    return {
      message: request.alreadyDeleting
        ? `${who} is signed out and blocked. The game is already deleting this account.`
        : `${who} is signed out and blocked. The game deletes all their data within about a minute.`,
      requestId: request.id,
    };
  }

  async findExistingIds(ids: string[]): Promise<string[]> {
    return this.userRepo.findExistingIds(ids);
  }

  /** Staff accounts for ADM-47 (Staff & roles). */
  async findStaff() {
    return this.userRepo.findStaff();
  }

  /** ADM-47: a new staff role; the session ends so the new rights apply. */
  async setStaffRole(id: string, role: UserRole, currentAdminId?: string) {
    const userId = id.trim();
    this.assertNotSelf(userId, currentAdminId);
    const user = await this.userRepo.findById(userId);
    if (!user || !isStaffRole(user.role)) {
      throwNotFoundException('Staff account not found', userId);
    }
    await this.userRepo.setRole(userId, role);
    await this.invalidateCaches(userId);
    await this.redisService.del(`sessions:${userId}`);
    return { before: user.role, after: role };
  }

  async findBriefByIds(ids: string[]): Promise<UserBrief[]> {
    return this.userRepo.findBriefByIds(ids);
  }

  async countForPush(filter: PushCountFilter): Promise<number> {
    return this.userRepo.countForPush(filter);
  }

  async previewPlayers(filter: Record<string, unknown>, limit: number) {
    return this.userRepo.previewPlayers(filter, limit);
  }

  async listForPush(
    filter: PushCountFilter & { limit: number },
  ): Promise<UserBrief[]> {
    return this.userRepo.listForPush(filter);
  }

  async findPushRecipientBatch(
    filter: PushCountFilter & { limit: number },
  ): Promise<PushRecipient[]> {
    return this.userRepo.findPushRecipientBatch(filter);
  }

  async listPushIds(filter: PushCountFilter, limit: number): Promise<string[]> {
    const rows = await this.userRepo.listForPush({ ...filter, limit });
    return rows.map((row) => row.id);
  }

  async findPushRecipientsByIds(ids: string[]): Promise<PushRecipient[]> {
    return this.userRepo.findPushRecipientsByIds(ids);
  }

  /** Drops dead installation ids and clears the user caches the game server reads. */
  async clearInvalidFids(userIds: string[]): Promise<void> {
    const unique = [...new Set(userIds)];
    if (!unique.length) return;

    await this.userRepo.clearFids(unique);

    for (let index = 0; index < unique.length; index += 20) {
      await Promise.all(
        unique
          .slice(index, index + 20)
          .map((userId) => this.invalidateCaches(userId)),
      );
    }
  }

  async getUserFid(id: string): Promise<string | null> {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid user id!');
    }

    const user = await this.userRepo.findById(id, { fid: 1 });

    if (!user) {
      throwNotFoundException('User do not found!', id);
    }

    return user.fid ?? null;
  }

  private async toFullDocument(
    user: MongoEntity<User> & { rankText?: string },
  ): Promise<UserFullDoc> {
    const rankText =
      user.rankText ?? (await this.getRankText(user.rank, Language.ENGLISH));

    return {
      id: String(user._id),
      fid: user.fid ?? null,
      playerId: user.playerId,
      firstName: user.firstName ?? null,
      lastName: user.lastName ?? null,
      picture: user.picture ?? null,
      liveStatus: user.liveStatus,
      accStatus: user.accStatus,
      role: user.role,
      primaryPlatform: user.primaryPlatform ?? null,
      totalCoins: user.totalCoins ?? 0,
      totalTickets: user.totalTickets ?? 0,
      totalRc: user.totalRc ?? 0,
      totalRg: user.totalRg ?? 0,
      totalXp: user.totalXp ?? 0,
      totalDriftScore: user.totalDriftScore ?? 0,
      rank: user.rank,
      rankText,
      level: user.level ?? 1,
      levelTarget: user.levelTarget ?? 0,
      tutorialProgress: user.tutorialProgress ?? 0,
      createdAt: user.createdAt!,
      updatedAt: user.updatedAt!,
    };
  }

  private async toEnglishDocument(user: MongoEntity<User>): Promise<UserDoc> {
    const rankText = await this.getRankText(user.rank, Language.ENGLISH);

    return {
      id: String(user._id),
      playerId: user.playerId,
      firstName: user.firstName ?? null,
      lastName: user.lastName ?? null,
      picture: user.picture ?? null,
      liveStatus: user.liveStatus,
      accStatus: user.accStatus,
      role: user.role,
      primaryPlatform: user.primaryPlatform ?? null,
      totalCoins: user.totalCoins ?? 0,
      totalTickets: user.totalTickets ?? 0,
      totalRc: user.totalRc ?? 0,
      totalRg: user.totalRg ?? 0,
      totalXp: user.totalXp ?? 0,
      totalDriftScore: user.totalDriftScore ?? 0,
      rank: user.rank,
      rankText,
      level: user.level ?? 1,
      tutorialProgress: user.tutorialProgress ?? 0,
      createdAt: user.createdAt!,
    };
  }

  private async getRankText(rank: number, lang: Language): Promise<string> {
    const playerRank = await this.playerRankService.findByRank(rank, lang);
    return playerRank.displayName ?? '';
  }

  /**
   * Clears shared user Redis keys the user backend reads (`userData:{id}:…`).
   * Uses explicit DELs (not SCAN) so block/update cannot leave a stale ACTIVE
   * `full`/`user` lang cache that auth would still trust.
   */
  private async invalidateCaches(userId: string): Promise<void> {
    await Promise.all([
      this.redisService.del(`userData:${userId}:canonical`),
      this.redisService.delLangKeys(`userData:${userId}:full`),
      this.redisService.delLangKeys(`userData:${userId}:user`),
    ]);
  }

  async getWalletBalances(userId: string): Promise<{
    totalRc: number;
    totalRg: number;
    totalCoins: number;
    totalTickets: number;
  }> {
    const user = await this.userRepo.findById(userId.trim());
    if (!user) {
      throwNotFoundException('User not found!', userId);
    }

    return {
      totalRc: user.totalRc ?? 0,
      totalRg: user.totalRg ?? 0,
      totalCoins: user.totalCoins ?? 0,
      totalTickets: user.totalTickets ?? 0,
    };
  }
}

/** Same code as DriftGame's rename (`USERNAME_TAKEN`). */
function usernameTaken(name: unknown): ConflictException {
  const shown = typeof name === 'string' ? name.trim() : '';
  return new ConflictException({
    code: 'USERNAME_TAKEN',
    message: `The name "${shown}" is already used by another account (names are unique, ignoring case).`,
  });
}

/** E11000 from the unique Username index (a name taken between the check and the write). */
function isFirstNameDuplicate(error: unknown): boolean {
  const e = error as { code?: number; keyPattern?: Record<string, unknown> };
  return e?.code === 11000 && e.keyPattern?.firstName !== undefined;
}
