import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import { Test, TestingModule } from '@nestjs/testing';
import { USER_PURGE_STEPS, UserService } from './user.service';
import { UserAccStatus, UserRole } from './schemas/user.schema';
import { UserRepository } from './repositories/user.repository';
import { UserNameHistoryRepository } from './repositories/user-name-history.repository';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { FriendReqService } from '../friend-req/friend-req.service';
import { RewardProgressService } from '../daily-reward/reward-progress.service';
import { AchievementProgressService } from '../achievement-progress/achievement-progress.service';
import { LevelProgressService } from '../level-progress/level-progress.service';
import { PlayerlevelService } from '../playerlevel/playerlevel.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { DeleteAccReqService } from '../delete-acc-req/delete-acc-req.service';
import {
  ACCOUNT_DELETION_GRACE_DAYS,
  ACCOUNT_DELETION_GRACE_MS,
} from '../delete-acc-req/delete-acc-req.constants';
import { FeedbackService } from '../feedback/feedback.service';
import { GameOpenService } from '../game-open/game-open.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { RankProgressService } from '../rank-progress/rank-progress.service';
import { PlayerRankStateService } from '../player-rank-state/player-rank-state.service';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { PlayerBlockService } from '../player-block/player-block.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import { AssetDataService } from '../assetData/assetData.service';
import { CarConfigService } from '../car-config/car-config.service';
import { SocketService } from '../socket/socket.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { AuthService } from '../auth/auth.service';
import { MissionBoardService } from '../mission/mission-board.service';
import { MissionProgressService } from '../mission-progress/mission-progress.service';
import { InboxService } from '../inbox/inbox.service';
import { NotifService } from '../notif/notif.service';
import { PlaySessionService } from '../play-session/play-session.service';
import { WalletService } from '../wallet/wallet.service';
import { AccountPurgeRegistry } from '../account-purge/account-purge.registry';
import { RemoteConfigService } from '../config/config.service';
import { LOBBY_DEFAULTS, type LobbyConfig } from '../config/keys/lobby.schema';
import { GameModeCode } from '../gamemode/types/game-mode-code';
import { LobbyPopupModule } from '../lobby-popup/lobby-popup.module';
import { MatchSettleModule } from '../match-settle/match-settle.module';
import { MatchmakingModule } from '../matchmaking/matchmaking.module';
import { AchievementProgressTrxnModule } from '../achievement-progress-trxn/achievement-progress-trxn.module';
import { MissionProgressTransactionModule } from '../mission-progress-transactions/mission-progress-transaction.module';
import { SettingsModule } from '../settings/settings.module';
import { MatchHistoryModule } from '../match-history/match-history.module';
import { CrewModule } from '../crew/crew.module';
import { BattlePassModule } from '../battle-pass/battle-pass.module';
import { LiveEventsModule } from '../live-events/live-events.module';
import { RewardGrantModule } from '../reward-grant/reward-grant.module';
import { StoreModule } from '../store/store.module';
import { PlatesModule } from '../plates/plates.module';
import { RenameCardCreditsModule } from '../rename-card/rename-card-credits.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { ProfileViewsModule } from '../profile-views/profile-views.module';

describe('UserService', () => {
  let service: UserService;

  const stub = {};

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserService,
        { provide: UserRepository, useValue: stub },
        { provide: UserNameHistoryRepository, useValue: stub },
        { provide: GameSettingService, useValue: stub },
        { provide: LeaderboardService, useValue: stub },
        { provide: FriendReqService, useValue: stub },
        { provide: RewardProgressService, useValue: stub },
        { provide: AchievementProgressService, useValue: stub },
        { provide: LevelProgressService, useValue: stub },
        { provide: PlayerlevelService, useValue: stub },
        { provide: PlayerInventoryService, useValue: stub },
        { provide: PlayerRankService, useValue: stub },
        { provide: DeleteAccReqService, useValue: stub },
        { provide: FeedbackService, useValue: stub },
        { provide: GameOpenService, useValue: stub },
        { provide: MatchPlayerDataService, useValue: stub },
        { provide: RankProgressService, useValue: stub },
        { provide: PlayerRankStateService, useValue: stub },
        { provide: RecentPlayerService, useValue: stub },
        { provide: PlayerBlockService, useValue: stub },
        { provide: GameDataTrxnService, useValue: stub },
        { provide: UserAuthProviderService, useValue: stub },
        { provide: AssetDataService, useValue: stub },
        { provide: CarConfigService, useValue: stub },
        { provide: SocketService, useValue: stub },
        { provide: RedisService, useValue: stub },
        { provide: LocalizationService, useValue: stub },
        { provide: AuthService, useValue: stub },
        { provide: MissionBoardService, useValue: stub },
        { provide: MissionProgressService, useValue: stub },
        { provide: InboxService, useValue: stub },
        { provide: NotifService, useValue: stub },
        { provide: PlaySessionService, useValue: stub },
        { provide: WalletService, useValue: stub },
        { provide: AccountPurgeRegistry, useValue: stub },
        { provide: RemoteConfigService, useValue: stub },
      ],
    }).compile();

    service = module.get<UserService>(UserService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('selected mode (MF12, Lobby Config #25–28)', () => {
    const USER_ID = '65f000000000000000000002';
    let lobby: LobbyConfig;
    const userRepo = { setSelectedMode: jest.fn() };
    const redis = {
      get: jest.fn(),
      set: jest.fn(),
      del: jest.fn(),
      delLangKeys: jest.fn(),
    };
    const remoteConfig = { get: jest.fn(async () => lobby) };
    const gameSettings = { getUserLang: jest.fn(async () => 'en') };
    const local = { translateByI18: jest.fn(() => 'Mode unavailable') };

    beforeEach(() => {
      jest.clearAllMocks();
      lobby = structuredClone(LOBBY_DEFAULTS);
      Object.assign(service as unknown as Record<string, unknown>, {
        userRepo,
        redisService: redis,
        remoteConfig,
        gameSettingService: gameSettings,
        localService: local,
      });
    });

    it('SELECT saves a live mode and writes through the cache', async () => {
      userRepo.setSelectedMode.mockResolvedValueOnce({
        selectedMode: 'elimination',
      });

      await expect(
        service.setSelectedMode(USER_ID, GameModeCode.ELIMINATION),
      ).resolves.toEqual({ data: { selected_mode: 'elimination' } });
      expect(userRepo.setSelectedMode).toHaveBeenCalledWith(
        USER_ID,
        'elimination',
      );
      expect(redis.set).toHaveBeenCalledWith(
        `userData:${USER_ID}:canonical`,
        expect.objectContaining({ selectedMode: 'elimination' }),
      );
    });

    it('a locked mode gets 409 MODE_UNAVAILABLE with the admin message', async () => {
      lobby.modes.drift_club.auto_enabled = false;
      lobby.modes.drift_club.custom_enabled = false;
      lobby.modes.drift_club.message = { en: 'Back soon' } as never;

      await expect(
        service.setSelectedMode(USER_ID, GameModeCode.DRIFT_CLUB),
      ).rejects.toMatchObject({
        response: { code: 'MODE_UNAVAILABLE', message: 'Back soon' },
      });
      expect(userRepo.setSelectedMode).not.toHaveBeenCalled();
    });

    it('a post-launch mode still off cannot be selected', async () => {
      await expect(
        service.setSelectedMode(USER_ID, GameModeCode.ROYAL_CHASE),
      ).rejects.toMatchObject({ response: { code: 'MODE_UNAVAILABLE' } });
    });

    it('profile load resolves the cached choice against Lobby Config', async () => {
      redis.get.mockResolvedValue(
        JSON.stringify({ id: '1234567890', selected_mode: 'drift_club' }),
      );
      await expect(
        service.findById(USER_ID, false, 'en' as never),
      ).resolves.toEqual({
        data: { id: '1234567890', selected_mode: 'drift_club' },
      });

      lobby.modes.drift_club.auto_enabled = false;
      lobby.modes.drift_club.custom_enabled = false;
      await expect(
        service.findById(USER_ID, false, 'en' as never, 'selected_mode'),
      ).resolves.toEqual({ data: { selected_mode: 'drift_duel' } });
    });

    it('a Captain who never picked gets Drift Duel', async () => {
      redis.get.mockResolvedValue(JSON.stringify({ id: '1234567890' }));
      await expect(
        service.findById(USER_ID, false, 'en' as never, 'selected_mode'),
      ).resolves.toEqual({ data: { selected_mode: 'drift_duel' } });
    });
  });

  describe('guest link prompt (M02)', () => {
    const USER_ID = '65f000000000000000000001';
    const userRepo = {
      recordCompletedMatch: jest.fn(),
      markLinkPromptDismissed: jest.fn(),
      findById: jest.fn(),
    };
    const redis = { set: jest.fn(), del: jest.fn(), delLangKeys: jest.fn() };
    const auth = { getUserProviderTypes: jest.fn() };

    beforeEach(() => {
      jest.clearAllMocks();
      auth.getUserProviderTypes.mockResolvedValue([AuthType.GUEST]);
      Object.assign(service as unknown as Record<string, unknown>, {
        userRepo,
        redisService: redis,
        authService: auth,
      });
    });

    it('recordCompletedMatch writes through the cache when counted', async () => {
      userRepo.recordCompletedMatch.mockResolvedValueOnce({
        completedMatches: 3,
      });

      await expect(service.recordCompletedMatch(USER_ID, 'm1')).resolves.toBe(
        true,
      );
      expect(userRepo.recordCompletedMatch).toHaveBeenCalledWith(USER_ID, 'm1');
      expect(redis.set).toHaveBeenCalledWith(
        `userData:${USER_ID}:canonical`,
        expect.objectContaining({ completedMatches: 3 }),
      );
    });

    it('recordCompletedMatch is a no-op for an already counted matchId', async () => {
      userRepo.recordCompletedMatch.mockResolvedValueOnce(null);

      await expect(service.recordCompletedMatch(USER_ID, 'm1')).resolves.toBe(
        false,
      );
      expect(redis.set).not.toHaveBeenCalled();
    });

    it('dismissLinkPrompt marks it shown and returns showLinkPrompt false', async () => {
      userRepo.markLinkPromptDismissed.mockResolvedValueOnce({
        completedMatches: 10,
        linkPromptDismissedAt: new Date(),
      });

      await expect(service.dismissLinkPrompt(USER_ID)).resolves.toEqual({
        data: {
          completedMatches: 10,
          accountLinked: false,
          showLinkPrompt: false,
        },
      });
      expect(redis.set).toHaveBeenCalled();
    });

    it('dismissLinkPrompt twice is idempotent', async () => {
      userRepo.markLinkPromptDismissed.mockResolvedValueOnce(null);
      userRepo.findById.mockResolvedValueOnce({ completedMatches: 12 });

      await expect(service.dismissLinkPrompt(USER_ID)).resolves.toEqual({
        data: {
          completedMatches: 12,
          accountLinked: false,
          showLinkPrompt: false,
        },
      });
      expect(redis.set).not.toHaveBeenCalled();
    });
  });

  describe('blockForSuspension (Customer Support rule 17)', () => {
    const USER_ID = '65f000000000000000000003';
    const userRepo = { blockForSuspension: jest.fn() };
    const redis = { del: jest.fn(), delLangKeys: jest.fn() };

    beforeEach(() => {
      jest.clearAllMocks();
      Object.assign(service as unknown as Record<string, unknown>, {
        userRepo,
        redisService: redis,
      });
    });

    it('drops the cached profile, so the next sign-in reads BLOCKED and gets APP-12', async () => {
      userRepo.blockForSuspension.mockResolvedValueOnce(true);

      expect(await service.blockForSuspension(USER_ID)).toBe(true);
      expect(redis.del).toHaveBeenCalledWith(`userData:${USER_ID}:canonical`);
      expect(redis.delLangKeys).toHaveBeenCalledWith(
        `userData:${USER_ID}:full`,
      );
      expect(redis.delLangKeys).toHaveBeenCalledWith(
        `userData:${USER_ID}:user`,
      );
    });

    it('no account: nothing to drop', async () => {
      userRepo.blockForSuspension.mockResolvedValueOnce(false);

      expect(await service.blockForSuspension(USER_ID)).toBe(false);
      expect(redis.del).not.toHaveBeenCalled();
    });
  });

  describe('BF28 · Legal #3: deletion waits a 30-day grace', () => {
    const USER_ID = '65f000000000000000000004';
    const delAccReqService = { create: jest.fn() };
    const authService = { revokeSession: jest.fn() };
    const socketService = { disconnectByUserId: jest.fn() };

    beforeEach(() => {
      jest.clearAllMocks();
      Object.assign(service as unknown as Record<string, unknown>, {
        delAccReqService,
        authService,
        socketService,
        gameSettingService: { getUserLang: jest.fn(async () => 'en') },
        localService: { translateByI18: jest.fn(() => 'ok') },
      });
    });

    it('the request signs the Captain out (session + sockets), so only a fresh sign-in, which cancels it, gets back in', async () => {
      await service.deleteById(USER_ID);
      expect(delAccReqService.create).toHaveBeenCalledTimes(1);
      expect(authService.revokeSession).toHaveBeenCalledWith(USER_ID);
      expect(socketService.disconnectByUserId).toHaveBeenCalledWith(USER_ID);
    });

    it('a sign-out failure does not fail the stored request', async () => {
      authService.revokeSession.mockRejectedValueOnce(new Error('redis down'));
      socketService.disconnectByUserId.mockRejectedValueOnce(new Error('io'));
      await expect(service.deleteById(USER_ID)).resolves.toEqual({
        message: 'ok',
      });
      expect(delAccReqService.create).toHaveBeenCalledTimes(1);
    });

    it('no sign-out when the request is refused (already pending)', async () => {
      delAccReqService.create.mockRejectedValueOnce(new Error('pending'));
      await expect(service.deleteById(USER_ID)).rejects.toThrow('pending');
      expect(authService.revokeSession).not.toHaveBeenCalled();
    });

    it('DELETE /user/delete/me schedules the purge 30 days after the request (not 30 s)', async () => {
      const now = new Date('2026-12-01T10:00:00.000Z').getTime();
      const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
      try {
        await service.deleteById(USER_ID);
      } finally {
        clock.mockRestore();
      }
      const arg = delAccReqService.create.mock.calls[0][0] as {
        userId: string;
        requestedAt: Date;
        deleteAt: Date;
      };
      expect(arg.userId).toBe(USER_ID);
      expect(arg.requestedAt.toISOString()).toBe('2026-12-01T10:00:00.000Z');
      expect(arg.deleteAt.toISOString()).toBe('2026-12-31T10:00:00.000Z');
      expect(ACCOUNT_DELETION_GRACE_DAYS).toBe(30);
      expect(ACCOUNT_DELETION_GRACE_MS).toBe(30 * 24 * 60 * 60 * 1000);
    });
  });

  describe('account purge (deleteUserAllData)', () => {
    const USER_ID = '65f000000000000000000002';
    const ok = () => jest.fn().mockResolvedValue({ deletedCount: 1 });
    let deps: Record<string, Record<string, jest.Mock>>;

    beforeEach(() => {
      deps = {
        achmtProgressService: { deleteByUserId: ok() },
        feedbackService: { deleteByUserId: ok() },
        friendReqService: { deleteByUserId: ok() },
        gameOpenService: { deleteByUserId: ok() },
        leaderBoardService: {
          deleteByUserId: ok(),
          setEligibleForUser: jest.fn().mockResolvedValue(undefined),
        },
        levelProgressService: { deleteByUserId: ok() },
        matchPlayerDataService: { deleteByUserId: ok() },
        rankProgressService: { deleteByUserId: ok() },
        playerRankStateService: { deleteByUserId: ok() },
        recentPlayerService: { deleteByUserId: ok() },
        playerBlockService: { deleteByUserId: ok() },
        rewardProgressService: { deleteByUserId: ok() },
        missionProgressService: { deleteByUserId: ok() },
        gameDataTrxnService: { deleteByUserId: ok() },
        playerInvService: { deleteByUserId: ok() },
        carConfigService: { deleteByUserId: ok() },
        gameSettingService: { deleteByUserId: ok() },
        inboxService: { deleteByUserId: ok() },
        notifService: { deleteByUserId: ok() },
        playSessionService: { deleteByUserId: ok() },
        walletService: { deleteDailyCountersByUserId: ok() },
        lobbyPopupService: { deleteByUserId: ok() },
        matchSettleService: { deleteTrainingBestsByUserId: ok() },
        matchmakingService: { deleteByUserId: ok() },
        achmtTrxnService: { deleteByUserId: ok() },
        missionTrxnService: { deleteByUserId: ok() },
        dataExportService: { deleteByUserId: ok() },
        nameHistoryRepo: { deleteByUserId: ok() },
        matchHistoryService: {
          anonymiseCaptain: jest.fn().mockResolvedValue(1),
        },
        crewService: { purgeMember: ok() },
        battlePassService: { deleteByUserId: ok() },
        liveEventsService: { deleteByUserId: ok() },
        rewardGrantService: { deleteByUserId: ok() },
        storeFrontRepo: { deleteByUserId: ok() },
        platesService: { purge: ok() },
        renameCredits: { deleteByUserId: ok() },
        analyticsIdentity: { deleteByUserId: ok() },
        profileViews: { deleteByUserId: ok() },
        ga4Transport: {
          // EV-025: the deletion's crew events go out first.
          sendDeletionEvents: jest.fn().mockResolvedValue(0),
          dropUser: jest.fn().mockReturnValue(0),
        },
        wishNotices: { deleteByUserId: ok() },
        userAuthProviderService: { deleteByUserId: ok() },
        userRepo: {
          delete: ok(),
          findById: jest.fn().mockResolvedValue({ playerId: 'SX42' }),
        },
        redisService: {
          del: jest.fn().mockResolvedValue(1),
          delLangKeys: jest.fn().mockResolvedValue(undefined),
          delPattern: jest.fn().mockResolvedValue(undefined),
        },
      };
      // M12 steps come from their own modules, registered as at app start.
      const registry = new AccountPurgeRegistry();
      const d = (key: string) => deps[key] as never;
      for (const mod of [
        new LobbyPopupModule(registry, d('lobbyPopupService')),
        new MatchSettleModule(registry, d('matchSettleService')),
        new MatchmakingModule(registry, d('matchmakingService')),
        new AchievementProgressTrxnModule(registry, d('achmtTrxnService')),
        new MissionProgressTransactionModule(registry, d('missionTrxnService')),
        new SettingsModule(registry, d('dataExportService')),
        new MatchHistoryModule(registry, d('matchHistoryService')),
        new CrewModule(registry, d('crewService')),
        new BattlePassModule(registry, d('battlePassService')),
        new LiveEventsModule(registry, d('liveEventsService')),
        new RewardGrantModule(registry, d('rewardGrantService')),
        new StoreModule(registry, d('storeFrontRepo'), d('wishNotices')),
        new PlatesModule(registry, d('platesService')),
        new RenameCardCreditsModule(registry, d('renameCredits')),
        new AnalyticsModule(
          registry,
          d('analyticsIdentity'),
          d('ga4Transport'),
        ),
        new ProfileViewsModule(registry, d('profileViews')),
      ]) {
        mod.onModuleInit();
      }
      Object.assign(service as unknown as Record<string, unknown>, {
        purgeRegistry: registry,
      });
      Object.assign(service as unknown as Record<string, unknown>, deps);
    });

    it('runs every step, the new ones included', async () => {
      const res = await service.deleteUserAllData(USER_ID);

      expect(res.done).toBe(true);
      expect([...res.completedSteps].sort()).toEqual(
        [...USER_PURGE_STEPS].sort(),
      );
    });

    it('reward-grant: deletes the Captain grant rows (Maulik 9)', async () => {
      const res = await service.deleteUserAllData(USER_ID);

      expect(res.completedSteps).toContain('reward-grant');
      expect(deps.rewardGrantService.deleteByUserId).toHaveBeenCalledWith(
        USER_ID,
      );
    });

    it('play-sessions: deletes the Captain sessions; a failure keeps the user row for the retry', async () => {
      const fail = new Error('play_sessions down');
      deps.playSessionService.deleteByUserId.mockRejectedValueOnce(fail);

      const first = await service.deleteUserAllData(USER_ID);

      expect(deps.playSessionService.deleteByUserId).toHaveBeenCalledWith(
        USER_ID,
      );
      expect(first).toMatchObject({
        done: false,
        failedStep: 'play-sessions',
        error: 'play_sessions down',
      });
      expect(first.completedSteps).not.toContain('play-sessions');
      expect(first.completedSteps).toContain('daily-counters');
      expect(deps.userRepo.delete).not.toHaveBeenCalled();

      jest.clearAllMocks();
      const retry = await service.deleteUserAllData(
        USER_ID,
        first.completedSteps,
      );

      expect(retry.done).toBe(true);
      expect(retry.completedSteps).toContain('play-sessions');
      expect(deps.playSessionService.deleteByUserId).toHaveBeenCalledTimes(1);
      expect(
        deps.walletService.deleteDailyCountersByUserId,
      ).not.toHaveBeenCalled();
      expect(deps.userRepo.delete).toHaveBeenCalledWith(USER_ID);
    });

    it('daily-counters: deletes the Captain counters; a failure keeps the user row for the retry', async () => {
      deps.walletService.deleteDailyCountersByUserId.mockRejectedValueOnce(
        new Error('daily_counters down'),
      );

      const first = await service.deleteUserAllData(USER_ID);

      expect(
        deps.walletService.deleteDailyCountersByUserId,
      ).toHaveBeenCalledWith(USER_ID);
      expect(first).toMatchObject({
        done: false,
        failedStep: 'daily-counters',
      });
      expect(first.completedSteps).toContain('play-sessions');
      expect(deps.userRepo.delete).not.toHaveBeenCalled();

      jest.clearAllMocks();
      const retry = await service.deleteUserAllData(
        USER_ID,
        first.completedSteps,
      );

      expect(retry.done).toBe(true);
      expect(retry.completedSteps).toContain('daily-counters');
      expect(
        deps.walletService.deleteDailyCountersByUserId,
      ).toHaveBeenCalledTimes(1);
      expect(deps.playSessionService.deleteByUserId).not.toHaveBeenCalled();
      expect(deps.userRepo.delete).toHaveBeenCalledWith(USER_ID);
    });

    it('M12 hooks: each module purges its own rows for this Captain', async () => {
      await service.deleteUserAllData(USER_ID);

      for (const [dep, fn] of [
        ['lobbyPopupService', 'deleteByUserId'],
        ['matchSettleService', 'deleteTrainingBestsByUserId'],
        ['matchmakingService', 'deleteByUserId'],
        ['achmtTrxnService', 'deleteByUserId'],
        ['missionTrxnService', 'deleteByUserId'],
        ['dataExportService', 'deleteByUserId'],
        ['nameHistoryRepo', 'deleteByUserId'],
        ['renameCredits', 'deleteByUserId'],
        ['analyticsIdentity', 'deleteByUserId'],
        ['ga4Transport', 'dropUser'],
        ['wishNotices', 'deleteByUserId'],
        ['profileViews', 'deleteByUserId'],
      ]) {
        expect(deps[dep][fn]).toHaveBeenCalledWith(USER_ID);
      }
    });

    it('a module step that was never registered fails (retried later), the user row stays', async () => {
      Object.assign(service as unknown as Record<string, unknown>, {
        purgeRegistry: new AccountPurgeRegistry(),
      });

      const res = await service.deleteUserAllData(USER_ID);

      expect(res.done).toBe(false);
      expect(res.error).toMatch(/is not registered/);
      expect(res.completedSteps).not.toContain('crew');
      expect(deps.userRepo.delete).not.toHaveBeenCalled();
    });

    it('match-history: anonymised by user id and public Player ID, never deleted (Legal Rule 3)', async () => {
      await service.deleteUserAllData(USER_ID);

      expect(deps.matchHistoryService.anonymiseCaptain).toHaveBeenCalledWith([
        USER_ID,
        'SX42',
      ]);
    });

    it('records kept on deletion are untouched without a wipe', async () => {
      await service.deleteUserAllData(USER_ID);

      expect(deps.leaderBoardService.deleteByUserId).not.toHaveBeenCalled();
      expect(deps.matchPlayerDataService.deleteByUserId).not.toHaveBeenCalled();
      expect(deps.gameDataTrxnService.deleteByUserId).not.toHaveBeenCalled();
    });

    it('leaderboard-unhide: rows return as "Deleted Captain" only after every child step, staff stay hidden', async () => {
      deps.matchHistoryService.anonymiseCaptain.mockRejectedValueOnce(
        new Error('match history down'),
      );
      const first = await service.deleteUserAllData(USER_ID);
      expect(first.failedStep).toBe('match-history');
      expect(deps.leaderBoardService.setEligibleForUser).not.toHaveBeenCalled();

      const retry = await service.deleteUserAllData(
        USER_ID,
        first.completedSteps,
      );
      expect(retry.done).toBe(true);
      expect(deps.leaderBoardService.setEligibleForUser).toHaveBeenCalledWith(
        USER_ID,
        true,
      );

      jest.clearAllMocks();
      deps.userRepo.findById.mockResolvedValue({ role: UserRole.ADMIN });
      await service.deleteUserAllData(USER_ID);
      expect(deps.leaderBoardService.setEligibleForUser).not.toHaveBeenCalled();
    });

    it('leaderboard-unhide runs only after the account row is deleted (no real name on the board)', async () => {
      await service.deleteUserAllData(USER_ID);

      const unhide =
        deps.leaderBoardService.setEligibleForUser.mock.invocationCallOrder[0];
      expect(unhide).toBeGreaterThan(
        deps.userRepo.delete.mock.invocationCallOrder[0],
      );
    });

    it('user step fails → rows stay hidden; the retry deletes the row, then unhides', async () => {
      deps.userRepo.delete.mockRejectedValueOnce(new Error('users down'));

      const first = await service.deleteUserAllData(USER_ID);

      expect(first).toMatchObject({ done: false, failedStep: 'user' });
      expect(first.completedSteps).not.toContain('leaderboard-unhide');
      expect(deps.leaderBoardService.setEligibleForUser).not.toHaveBeenCalled();

      const retry = await service.deleteUserAllData(
        USER_ID,
        first.completedSteps,
        { boardUnhide: true },
      );
      expect(retry.done).toBe(true);
      expect(deps.leaderBoardService.setEligibleForUser).toHaveBeenCalledWith(
        USER_ID,
        true,
      );
    });

    it('the request decision wins: false keeps a banned Captain hidden, true needs no role read', async () => {
      await service.deleteUserAllData(USER_ID, [], { boardUnhide: false });
      expect(deps.leaderBoardService.setEligibleForUser).not.toHaveBeenCalled();

      jest.clearAllMocks();
      deps.userRepo.findById.mockResolvedValue({ role: UserRole.ADMIN });
      await service.deleteUserAllData(USER_ID, [], { boardUnhide: true });
      expect(deps.leaderBoardService.setEligibleForUser).toHaveBeenCalledWith(
        USER_ID,
        true,
      );
    });

    it('name-history: old names are released only after Match History is anonymised', async () => {
      deps.matchHistoryService.anonymiseCaptain.mockRejectedValueOnce(
        new Error('match history down'),
      );

      const first = await service.deleteUserAllData(USER_ID);

      expect(first.failedStep).toBe('match-history');
      expect(deps.nameHistoryRepo.deleteByUserId).not.toHaveBeenCalled();

      const retry = await service.deleteUserAllData(
        USER_ID,
        first.completedSteps,
      );
      expect(retry.done).toBe(true);
      expect(deps.nameHistoryRepo.deleteByUserId).toHaveBeenCalledWith(USER_ID);
      expect(
        deps.nameHistoryRepo.deleteByUserId.mock.invocationCallOrder[0],
      ).toBeGreaterThan(
        deps.matchHistoryService.anonymiseCaptain.mock.invocationCallOrder[1],
      );
    });

    it('BF82: a guest left by "Switch to this account" goes as any deleted account (Legal Rule 3)', async () => {
      // The purge job's options for it: an active guest, so its rows come back.
      const res = await service.deleteUserAllData(USER_ID, [], {
        boardUnhide: true,
      });

      expect(res.done).toBe(true);
      // match history and board rows stay, as "Deleted Captain"
      expect(deps.matchHistoryService.anonymiseCaptain).toHaveBeenCalledWith([
        USER_ID,
        'SX42',
      ]);
      expect(deps.leaderBoardService.deleteByUserId).not.toHaveBeenCalled();
      expect(deps.leaderBoardService.setEligibleForUser).toHaveBeenCalledWith(
        USER_ID,
        true,
      );
      // name, profile, Username, friends, blocks, sign-ins and crew go
      expect(deps.userRepo.delete).toHaveBeenCalledWith(USER_ID);
      expect(deps.nameHistoryRepo.deleteByUserId).toHaveBeenCalledWith(USER_ID);
      expect(deps.friendReqService.deleteByUserId).toHaveBeenCalledWith(USER_ID);
      expect(deps.playerBlockService.deleteByUserId).toHaveBeenCalledWith(
        USER_ID,
      );
      expect(deps.userAuthProviderService.deleteByUserId).toHaveBeenCalledWith(
        USER_ID,
      );
      expect(deps.crewService.purgeMember).toHaveBeenCalledWith(USER_ID);
      // RC ledger kept without identity
      expect(deps.gameDataTrxnService.deleteByUserId).not.toHaveBeenCalled();
    });

    it('boardUnhideAtPurgeStart: active player yes; banned, staff or gone no', async () => {
      const cases: [unknown, boolean | undefined][] = [
        [{ role: null, accStatus: UserAccStatus.ACTIVE }, true],
        [{ role: null, accStatus: UserAccStatus.BLOCKED }, false],
        [{ role: UserRole.ADMIN, accStatus: UserAccStatus.ACTIVE }, false],
        [null, undefined],
      ];
      for (const [user, expected] of cases) {
        deps.userRepo.findById.mockResolvedValueOnce(user);
        await expect(service.boardUnhideAtPurgeStart(USER_ID)).resolves.toBe(
          expected,
        );
      }
    });

    it('redis-cache: sweeps every key holding the user id', async () => {
      await service.deleteUserAllData(USER_ID);

      expect(deps.redisService.delPattern).toHaveBeenCalledWith(`*${USER_ID}*`);
    });
  });
});
