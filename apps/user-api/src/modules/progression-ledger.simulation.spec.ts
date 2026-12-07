import { Test, TestingModule } from '@nestjs/testing';
import { Types } from 'mongoose';
import { LevelProgressService } from './level-progress/level-progress.service';
import { LevelProgressRepository } from './level-progress/repositories/level-progress.repository';
import { UserService } from './user/user.service';
import { PlayerlevelService } from './playerlevel/playerlevel.service';
import { LevelRewardService } from './reward-grant/level-reward.service';
import { RewardGrantItemStatus } from './reward-grant/schemas/reward-grant.schema';
import { GameDataService } from './gameData/gameData.service';
import { GameDataTrxnService } from './game-data-transaction/game-data-transaction.service';
import { QueueService } from './queue/queue.service';
import { RankProgressionService } from './player-rank-state/rank-progression.service';
import { RankConfigService } from './rank-config/rank-config.service';
import { PlayerRankStateService } from './player-rank-state/player-rank-state.service';
import { PlayerRankService } from './player-rank/player-rank.service';
import { RankProgressService } from './rank-progress/rank-progress.service';
import { RankRewardService } from './reward-grant/rank-reward.service';

const RANK_GRANT_ID = '6a1f00000000000000000005';
import { buildDefaultRankConfigPayload } from './rank-config/defaults/default-rank-config';
import { PlayerRankNo } from './user/schemas/user.schema';
import { RankSubTier } from './player-rank-state/schemas/player-rank-state.schema';
import { RankProgressReason } from './rank-progress/schemas/rank-progress.schema';
import { MissionProgressTransactionService } from './mission-progress-transactions/mission-progress-transaction.service';
import { MissionProgressTransactionRepository } from './mission-progress-transactions/repositories/mission-progress-transaction.repository';
import { MissionProgressService } from './mission-progress/mission-progress.service';
import { MissionService } from './mission/mission.service';
import { LocalizationService } from './localization/localization.service';
import { GameSettingService } from './game-setting/game-setting.service';
import { MissionProgressStatus } from './mission/types/mission.type';
import { AchievementProgressService } from './achievement-progress/achievement-progress.service';
import { AchmtProgressRepository } from './achievement-progress/repositories/achievement-progress.repository';
import { AchievementService } from './achievement/achievement.service';
import { GamemodeService } from './gamemode/gamemode.service';
import { MatchHistoryService } from './match-history/match-history.service';
import { AssetDataService } from './assetData/assetData.service';
import { RedisService } from './redis/redis.service';
import { AchievementProgressTrxnService } from './achievement-progress-trxn/achievement-progress-trxn.service';
import { AchievementTaskKey } from './achievement/types/achievement.type';
import { createEmptyAchievementTasks } from './achievement-progress/schemas/achievement-progress.schema';
import { AssetType } from './assetData/schemas/assetData.schema';
import { Language } from './game-setting/schemas/game-setting.schema';
import { MissionRewardService } from './reward-grant/mission-reward.service';

const USER_ID = '507f1f77bcf86cd799439011';
const MATCH_1 = '507f1f77bcf86cd799439021';
const MATCH_2 = '507f1f77bcf86cd799439022';
const MATCH_3 = '507f1f77bcf86cd799439023';
const REWARD_ID = '507f1f77bcf86cd799439099';
const PROGRESS_ID = '507f1f77bcf86cd799439088';

const rewardBundle = {
  gameData: {
    quantity: 25,
    isConsumable: false,
    isTradable: false,
    expiresAt: null,
  },
  assetData: {
    assetName: { en: 'Unlock', ar: 'Unlock' },
    assetType: AssetType.PLAYER_TITLE,
    assetId: 7,
    description: null,
  },
};

/**
 * One player, three matches.
 * Match 1 unlocks nothing.
 * Match 2 levels up.
 * Match 3 full-rank-up, mission complete+claim, and an achievement tier.
 * A follow-up case forces the reward grant to fail.
 */
describe('progression ledgers after matches', () => {
  const levelRows: Array<Record<string, unknown>> = [];
  const rankRows: Array<Record<string, unknown>> = [];
  const missionRows: Array<Record<string, unknown>> = [];
  const achievementRows: Array<Record<string, unknown>> = [];

  let levelService: LevelProgressService;
  let rankService: RankProgressionService;
  let missionTrxnService: MissionProgressTransactionService;
  let achievementService: AchievementProgressService;

  const grantInventoryCredits = jest.fn().mockResolvedValue(undefined);
  const createGameDataTrxn = jest.fn();
  /** BF16 (Maulik §83 #2): the mission claim pays table RC via the reward grant. */
  const missionRcGrant = jest.fn(async () => ({
    grantId: '507f1f77bcf86cd799439077',
    grantKey: 'mission_claim_rc',
    created: true,
    rc: { base: 20, granted: 20, transactionId: 'tx-mission' },
    item: null,
  }));
  /** M08: level-ups pay through the reward-grant path (RC + level item). */
  const levelGrant = jest.fn(async (_userId: string, level: number) => ({
    grantId: new Types.ObjectId().toHexString(),
    created: true,
    level,
    rc: { base: 50, granted: 50, transactionId: 'trx' },
    item: {
      itemCode: 'TRL-TBD-L02',
      status: RewardGrantItemStatus.GRANTED,
      assetType: null,
      assetId: null,
    },
  }));

  const levelRepo = {
    createMany: jest.fn(async (docs: Array<Record<string, unknown>>) => {
      levelRows.push(...docs);
    }),
  };

  const rankProgress = {
    createMany: jest.fn(async (docs: Array<Record<string, unknown>>) => {
      rankRows.push(...docs);
    }),
  };

  const achievementTrxn = {
    createMany: jest.fn(async (docs: Array<Record<string, unknown>>) => {
      achievementRows.push(...docs);
    }),
  };

  const missionRepo = {
    findByUserSeasonMission: jest.fn(async () => {
      return (
        missionRows.find(
          (row) =>
            row.userId === USER_ID && row.seasonId === 1 && row.missionId === 5,
        ) ?? null
      );
    }),
    create: jest.fn(async (doc: Record<string, unknown>) => {
      const saved = { ...doc, _id: 'mission-ledger-1' };
      missionRows.push(saved);
      return saved;
    }),
    tryReserveClaim: jest.fn(async (id: string, claimedAt: Date) => {
      const row = missionRows.find((item) => item._id === id);
      if (!row || row.status !== MissionProgressStatus.COMPLETED) return null;
      row.status = MissionProgressStatus.CLAIMED;
      row.claimedAt = claimedAt;
      return row;
    }),
    releaseClaim: jest.fn(async (id: string) => {
      const row = missionRows.find((item) => item._id === id);
      if (!row) return null;
      row.status = MissionProgressStatus.COMPLETED;
      row.claimedAt = null;
      row.gameDataTrnxId = null;
      return row;
    }),
    attachGameDataTrnxId: jest.fn(
      async (id: string, gameDataTrnxId: string) => {
        const row = missionRows.find((item) => item._id === id);
        if (!row) throw new Error('missing mission ledger');
        row.gameDataTrnxId = gameDataTrnxId;
        return row;
      },
    ),
  };

  const missionProgress = {
    findByUserAndSeason: jest.fn(),
    updateProgressItemStatus: jest.fn(async () => ({ _id: PROGRESS_ID })),
  };

  beforeEach(async () => {
    levelRows.length = 0;
    rankRows.length = 0;
    missionRows.length = 0;
    achievementRows.length = 0;
    jest.clearAllMocks();
    grantInventoryCredits.mockResolvedValue(undefined);
    createGameDataTrxn.mockResolvedValue({
      _id: '507f1f77bcf86cd799439077',
      id: '507f1f77bcf86cd799439077',
    });

    const levelModule: TestingModule = await Test.createTestingModule({
      providers: [
        LevelProgressService,
        { provide: LevelProgressRepository, useValue: levelRepo },
        {
          provide: UserService,
          useValue: {
            setLevelIfHigher: jest.fn().mockResolvedValue({ _id: USER_ID }),
          },
        },
        {
          provide: PlayerlevelService,
          useValue: {
            findPlayerLevelFromXp: jest.fn(),
            findByLevelNos: jest.fn(),
            getPlayerLevelInfo: jest
              .fn()
              .mockResolvedValue({ requiredXp: 500 }),
          },
        },
        {
          provide: GameDataService,
          useValue: {
            getGameAndAssetFullDocs: jest
              .fn()
              .mockResolvedValue([rewardBundle]),
            getGameAndAssetFullDoc: jest.fn().mockResolvedValue(rewardBundle),
          },
        },
        {
          provide: GameDataTrxnService,
          useValue: {
            grantInventoryCredits,
            create: createGameDataTrxn,
            createAuditOnlyMany: jest.fn(),
          },
        },
        {
          provide: QueueService,
          useValue: { addJob: jest.fn().mockResolvedValue(undefined) },
        },
        { provide: LevelRewardService, useValue: { grantLevel: levelGrant } },
      ],
    }).compile();
    levelService = levelModule.get(LevelProgressService);

    const rankModule: TestingModule = await Test.createTestingModule({
      providers: [
        RankProgressionService,
        {
          provide: RankConfigService,
          useValue: { getActive: jest.fn() },
        },
        {
          provide: PlayerRankStateService,
          useValue: {
            updateState: jest.fn(async (_u, patch) => ({
              ...patch,
              seasonId: 1,
            })),
          },
        },
        { provide: RankProgressService, useValue: rankProgress },
        {
          // G01: promotion RC + the MF5 first-ever guarded rank-up item
          // (inventory audit id = item grant id).
          provide: RankRewardService,
          useValue: {
            onFullRankPromotion: jest.fn(async () => {
              await grantInventoryCredits([{ _id: RANK_GRANT_ID }]);
              return {
                rc: { created: true },
                item: {
                  grantId: RANK_GRANT_ID,
                  created: true,
                  item: { itemCode: 'NFR-013', status: 'granted' },
                },
              };
            }),
          },
        },
      ],
    }).compile();
    rankService = rankModule.get(RankProgressionService);

    const missionModule: TestingModule = await Test.createTestingModule({
      providers: [
        MissionProgressTransactionService,
        {
          provide: MissionProgressTransactionRepository,
          useValue: missionRepo,
        },
        { provide: MissionProgressService, useValue: missionProgress },
        {
          provide: MissionService,
          useValue: {
            findBySeasonAndMissionId: jest.fn().mockResolvedValue({
              data: { rewardId: REWARD_ID, isActive: true },
            }),
          },
        },
        {
          provide: GameDataService,
          useValue: {
            getGameAndAssetFullDoc: jest.fn().mockResolvedValue(rewardBundle),
          },
        },
        {
          provide: GameDataTrxnService,
          useValue: { create: createGameDataTrxn },
        },
        {
          provide: MissionRewardService,
          useValue: { grantClaimedMission: missionRcGrant },
        },
        {
          provide: LocalizationService,
          useValue: { translateByI18: jest.fn().mockReturnValue('ok') },
        },
        {
          provide: GameSettingService,
          useValue: { getUserLang: jest.fn().mockResolvedValue(Language.EN) },
        },
      ],
    }).compile();
    missionTrxnService = missionModule.get(MissionProgressTransactionService);

    const achievementModule: TestingModule = await Test.createTestingModule({
      providers: [
        AchievementProgressService,
        {
          provide: AchmtProgressRepository,
          useValue: {
            findOneAndUpdateByUserId: jest.fn().mockResolvedValue({
              tasks: createEmptyAchievementTasks(),
            }),
          },
        },
        {
          provide: AchievementService,
          useValue: {
            findAll: jest.fn().mockResolvedValue({
              data: [
                {
                  taskKey: AchievementTaskKey.WIN_DUELS,
                  name: { en: 'Duels', ar: 'Duels' },
                  tiers: [
                    {
                      tier: 1,
                      requiredAmount: 1,
                      requiredTask: { en: 'Win 1', ar: 'Win 1' },
                      rewardId: REWARD_ID,
                    },
                  ],
                },
              ],
            }),
          },
        },
        { provide: UserService, useValue: {} },
        { provide: GamemodeService, useValue: {} },
        { provide: MatchHistoryService, useValue: {} },
        { provide: AssetDataService, useValue: {} },
        {
          provide: GameDataService,
          useValue: {
            getGameAndAssetFullDocs: jest
              .fn()
              .mockResolvedValue([rewardBundle]),
          },
        },
        { provide: GameSettingService, useValue: {} },
        {
          provide: LocalizationService,
          useValue: {
            translate: jest.fn((text: { en?: string }) => text?.en ?? ''),
          },
        },
        { provide: RedisService, useValue: { del: jest.fn() } },
        {
          provide: GameDataTrxnService,
          useValue: { grantInventoryCredits, createAuditOnlyMany: jest.fn() },
        },
        {
          provide: QueueService,
          useValue: { addJob: jest.fn().mockResolvedValue(undefined) },
        },
        {
          provide: AchievementProgressTrxnService,
          useValue: achievementTrxn,
        },
      ],
    }).compile();
    achievementService = achievementModule.get(AchievementProgressService);
    jest
      .spyOn(achievementService as any, 'resolveRewardsByRewardIds')
      .mockResolvedValue(
        new Map([
          [
            REWARD_ID,
            {
              assetName: 'Unlock',
              assetId: 7,
              assetType: AssetType.PLAYER_TITLE,
            },
          ],
        ]),
      );
    jest
      .spyOn(achievementService as any, 'invalidateUserCache')
      .mockResolvedValue(undefined);
  });

  function salik(rankXp: number, peak = PlayerRankNo.SALIK) {
    return {
      seasonId: 1,
      rank: PlayerRankNo.SALIK,
      subTier: RankSubTier.NONE,
      rankXp,
      demotionShieldActive: false,
      duelWinStreak: 0,
      peakRankThisSeason: peak,
      lastRankedMatchAt: null,
    };
  }

  it('writes all four ledgers when later matches unlock them, and skips match 1', async () => {
    const playerLevel = levelService['pLevelService'] as {
      findPlayerLevelFromXp: jest.Mock;
      findByLevelNos: jest.Mock;
    };

    // Match 1 — XP still under the level target, rank XP does not promote.
    playerLevel.findPlayerLevelFromXp.mockReturnValue({
      level: 1,
      levelTarget: 100,
    });
    const noLevel = await levelService.applyLevelUpsFromUser({
      _id: USER_ID,
      totalXp: 10,
      level: 1,
      levelTarget: 100,
    });
    await rankService.applyToUser(USER_ID, 1, {
      matchId: MATCH_1,
      seasonId: 1,
      config: buildDefaultRankConfigPayload(),
      currentState: salik(0) as never,
      now: new Date('2026-09-29T06:00:00.000Z'),
    });

    expect(noLevel).toBeUndefined();
    expect(levelRows).toHaveLength(0);
    expect(rankRows).toHaveLength(0);
    expect(missionRows).toHaveLength(0);
    expect(achievementRows).toHaveLength(0);

    // Match 2 — level-up only.
    playerLevel.findPlayerLevelFromXp.mockReturnValue({
      level: 2,
      levelTarget: 300,
    });
    playerLevel.findByLevelNos.mockResolvedValue([
      { level: 2, rewardId: REWARD_ID },
    ]);
    const leveled = await levelService.applyLevelUpsFromUser({
      _id: USER_ID,
      totalXp: 120,
      level: 1,
      levelTarget: 100,
    });

    expect(leveled?.levelPopUp.current_level).toBe(2);
    expect(levelRows).toEqual([
      expect.objectContaining({
        userId: USER_ID,
        prevLevel: 1,
        currentLevel: 2,
        acked: false,
        gameDataTrnxId: expect.any(String),
      }),
    ]);
    expect(Types.ObjectId.isValid(String(levelRows[0].gameDataTrnxId))).toBe(
      true,
    );
    expect(levelGrant).toHaveBeenCalledWith(USER_ID, 2, { lxpTotal: 120 });

    // Match 3 — full rank-up, mission completion, achievement tier.
    await rankService.applyToUser(USER_ID, 20, {
      matchId: MATCH_3,
      seasonId: 1,
      config: buildDefaultRankConfigPayload(),
      currentState: salik(290) as never,
      now: new Date('2026-09-29T07:00:00.000Z'),
    });

    const rankUp = rankRows.find(
      (row) =>
        row.reason === RankProgressReason.PROMOTE &&
        row.currentRank === PlayerRankNo.SAQR,
    );
    expect(rankUp).toEqual(
      expect.objectContaining({
        userId: USER_ID,
        prevRank: PlayerRankNo.SALIK,
        currentRank: PlayerRankNo.SAQR,
        matchId: MATCH_3,
        acked: false,
        gameDataTrnxId: expect.any(String),
      }),
    );

    missionProgress.findByUserAndSeason.mockResolvedValue({
      data: {
        _id: PROGRESS_ID,
        progress: [
          {
            missionId: 5,
            status: MissionProgressStatus.ACTIVE,
          },
        ],
      },
    });
    await missionTrxnService.completeMission({
      userId: USER_ID,
      seasonId: 1,
      missionId: 5,
    });
    expect(missionRows[0]).toEqual(
      expect.objectContaining({
        userId: USER_ID,
        seasonId: 1,
        missionId: 5,
        missionProgressId: PROGRESS_ID,
        rewardId: REWARD_ID,
        status: MissionProgressStatus.COMPLETED,
        acked: false,
      }),
    );
    expect(missionRows[0].gameDataTrnxId).toBeUndefined();

    missionProgress.findByUserAndSeason.mockResolvedValue({
      data: {
        _id: PROGRESS_ID,
        progress: [
          {
            missionId: 5,
            status: MissionProgressStatus.COMPLETED,
          },
        ],
      },
    });
    const claimed = await missionTrxnService.claimReward({
      userId: USER_ID,
      seasonId: 1,
      missionId: 5,
    });
    expect(claimed.gameDataTrnxId).toBe('507f1f77bcf86cd799439077');
    expect(missionRows[0]).toEqual(
      expect.objectContaining({
        status: MissionProgressStatus.CLAIMED,
        gameDataTrnxId: '507f1f77bcf86cd799439077',
        acked: false,
      }),
    );

    await (achievementService as any).applyProgressUpdates(
      USER_ID,
      [{ taskKey: AchievementTaskKey.WIN_DUELS, op: 'inc', delta: 1 }],
      Language.EN,
      MATCH_3,
    );

    expect(achievementRows).toEqual([
      expect.objectContaining({
        userId: USER_ID,
        taskKey: AchievementTaskKey.WIN_DUELS,
        tier: 1,
        requiredAmount: 1,
        progressValue: 1,
        rewardId: REWARD_ID,
        matchId: MATCH_3,
        acked: false,
        gameDataTrnxId: expect.any(String),
      }),
    ]);
    expect(
      Types.ObjectId.isValid(String(achievementRows[0].gameDataTrnxId)),
    ).toBe(true);
  });

  it('keeps unacked ledger rows and clears an ungranted mission id when the reward grant fails', async () => {
    const playerLevel = levelService['pLevelService'] as {
      findPlayerLevelFromXp: jest.Mock;
      findByLevelNos: jest.Mock;
    };
    playerLevel.findPlayerLevelFromXp.mockReturnValue({
      level: 2,
      levelTarget: 300,
    });
    playerLevel.findByLevelNos.mockResolvedValue([
      { level: 2, rewardId: REWARD_ID },
    ]);
    levelGrant.mockRejectedValueOnce(new Error('level grant down'));

    await expect(
      levelService.applyLevelUpsFromUser({
        _id: USER_ID,
        totalXp: 120,
        level: 1,
        levelTarget: 100,
      }),
    ).rejects.toThrow('level grant down');

    // M08: no row and no level claim before the grant, so a retry pays it.
    expect(levelRows).toHaveLength(0);
    const users = levelService['userService'] as {
      setLevelIfHigher: jest.Mock;
    };
    expect(users.setLevelIfHigher).not.toHaveBeenCalled();

    grantInventoryCredits.mockRejectedValueOnce(
      new Error('achievement grant down'),
    );
    await expect(
      (achievementService as any).applyProgressUpdates(
        USER_ID,
        [{ taskKey: AchievementTaskKey.WIN_DUELS, op: 'inc', delta: 1 }],
        Language.EN,
        MATCH_2,
      ),
    ).rejects.toThrow('achievement grant down');

    expect(achievementRows).toEqual([
      expect.objectContaining({
        userId: USER_ID,
        taskKey: AchievementTaskKey.WIN_DUELS,
        tier: 1,
        matchId: MATCH_2,
        acked: false,
        gameDataTrnxId: expect.any(String),
      }),
    ]);

    missionProgress.findByUserAndSeason.mockResolvedValue({
      data: {
        _id: PROGRESS_ID,
        progress: [{ missionId: 5, status: MissionProgressStatus.ACTIVE }],
      },
    });
    await missionTrxnService.completeMission({
      userId: USER_ID,
      seasonId: 1,
      missionId: 5,
    });
    missionProgress.findByUserAndSeason.mockResolvedValue({
      data: {
        _id: PROGRESS_ID,
        progress: [{ missionId: 5, status: MissionProgressStatus.COMPLETED }],
      },
    });
    missionRcGrant.mockRejectedValueOnce(new Error('mission grant down'));

    await expect(
      missionTrxnService.claimReward({
        userId: USER_ID,
        seasonId: 1,
        missionId: 5,
      }),
    ).rejects.toThrow('mission grant down');

    expect(missionRepo.releaseClaim).toHaveBeenCalledWith('mission-ledger-1');
    expect(missionRows[0]).toEqual(
      expect.objectContaining({
        status: MissionProgressStatus.COMPLETED,
        acked: false,
        gameDataTrnxId: null,
      }),
    );
  });
});
