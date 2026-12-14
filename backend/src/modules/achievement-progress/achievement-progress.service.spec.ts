import { Test, TestingModule } from '@nestjs/testing';
import { AchievementProgressService } from './achievement-progress.service';
import { AchmtProgressRepository } from './repositories/achievement-progress.repository';
import { AchievementService } from '../achievement/achievement.service';
import { UserService } from '../user/user.service';
import { GamemodeService } from '../gamemode/gamemode.service';
import { MatchHistoryService } from '../match-history/match-history.service';
import { AssetDataService } from '../assetData/assetData.service';
import { GameDataService } from '../gameData/gameData.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { RemoteConfigService } from '../config/config.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { QueueService } from '../queue/queue.service';
import { AchievementProgressTrxnService } from '../achievement-progress-trxn/achievement-progress-trxn.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import {
  AchievementTaskKey,
  ACHIEVEMENT_MODE_IDENTITY,
} from '../achievement/types/achievement.type';
import { createEmptyAchievementTasks } from './schemas/achievement-progress.schema';

const MODE_DD = 'mode-dd';
const MODE_ELIM = 'mode-elim';
const MODE_FTP = 'mode-ftp';

function tier(
  n: number,
  requiredAmount: number,
  rewardId = `reward-${n}`,
) {
  return {
    tier: n,
    requiredAmount,
    requiredTask: { en: `req ${n}`, ar: `req ${n}` },
    rewardId,
  };
}

function family(
  taskKey: AchievementTaskKey,
  gameMode: string,
  amounts: number[],
) {
  return {
    _id: `fam-${taskKey}`,
    taskKey,
    name: { en: taskKey, ar: taskKey },
    requiredTask: { en: taskKey, ar: taskKey },
    gameMode,
    tiers: amounts.map((amount, i) => tier(i + 1, amount, `r-${taskKey}-${i + 1}`)),
  };
}

describe('AchievementProgressService', () => {
  let service: AchievementProgressService;

  const mockRepo = {
    findByUserId: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    findOneAndUpdateByUserId: jest.fn(),
    deleteByUserId: jest.fn(),
  };

  const mockAchmt = {
    findAll: jest.fn(),
  };

  const mockGameSett = {
    getUserLang: jest.fn().mockResolvedValue(Language.EN),
  };

  const mockLocal = {
    translate: jest.fn((text: { en?: string } | string) =>
      typeof text === 'string' ? text : (text?.en ?? ''),
    ),
  };

  const mockRedis = {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
    mget: jest.fn().mockResolvedValue([]),
  };

  const mockGamemode = {
    getIdToIdentityMap: jest.fn().mockResolvedValue(
      new Map([
        [MODE_DD, ACHIEVEMENT_MODE_IDENTITY.DriftDual],
        [MODE_ELIM, ACHIEVEMENT_MODE_IDENTITY.Eliminate],
        [MODE_FTP, ACHIEVEMENT_MODE_IDENTITY.FreeToPlay],
      ]),
    ),
    getIdsByIdentities: jest.fn().mockResolvedValue(new Map()),
  };

  const mockGameData = {
    getGameAndAssetFullDocs: jest.fn().mockResolvedValue([]),
  };

  const mockAssetData = {};
  const mockUser = {};
  const mockMatchHistory = {};
  const mockGameDataTrxn = {
    grantInventoryCredits: jest.fn(),
    createAuditOnlyMany: jest.fn(),
  };
  const mockQueue = { addJob: jest.fn() };
  const mockAchievementTrxn = { createMany: jest.fn().mockResolvedValue(undefined) };

  const catalog = {
    data: [
      family(AchievementTaskKey.WIN_DUELS, MODE_DD, [1, 10, 50, 200, 500]),
      family(AchievementTaskKey.WIN_IN_ROW, MODE_DD, [2, 5, 10, 20, 50]),
      family(AchievementTaskKey.WIN_ELIMINATION, MODE_ELIM, [1, 10, 50, 200, 500]),
      family(AchievementTaskKey.STAY_TOP_2, MODE_ELIM, [1, 10, 50, 200, 500]),
      family(AchievementTaskKey.PHOTO_SNAPS, MODE_FTP, [10, 50, 100, 200, 500]),
      family(
        AchievementTaskKey.WIN_MICRO_CHALLENGES,
        MODE_FTP,
        [1, 10, 50, 200, 500],
      ),
      family(
        AchievementTaskKey.DRIFT_POINTS,
        MODE_FTP,
        [100000, 500000, 1000000, 2000000, 5000000],
      ),
    ],
  };

  function progressDoc(
    userId: string,
    tasks: Partial<ReturnType<typeof createEmptyAchievementTasks>>,
  ) {
    return {
      _id: `prog-${userId}`,
      userId,
      tasks: { ...createEmptyAchievementTasks(), ...tasks },
    };
  }

  function findTask(
    data: Awaited<ReturnType<AchievementProgressService['getUserAchmts']>>['data'],
    mode: string,
    taskKey: string,
  ) {
    const modeBlock = data.find((m) => m.gameModeIdentity === mode);
    return modeBlock?.tasks.find((t) => t.taskKey === taskKey);
  }

  beforeEach(async () => {
    jest.clearAllMocks();
    mockRedis.get.mockResolvedValue(null);
    mockAchmt.findAll.mockResolvedValue(catalog);
    mockGameSett.getUserLang.mockResolvedValue(Language.EN);

    // resolveRewardsByRewardIds: Redis miss → Mongo fallback empty
    mockRedis.mget = jest.fn().mockResolvedValue([]);
    mockGameData.getGameAndAssetFullDocs = jest.fn().mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AchievementProgressService,
        { provide: AchmtProgressRepository, useValue: mockRepo },
        { provide: AchievementService, useValue: mockAchmt },
        { provide: UserService, useValue: mockUser },
        { provide: GamemodeService, useValue: mockGamemode },
        { provide: MatchHistoryService, useValue: mockMatchHistory },
        { provide: AssetDataService, useValue: mockAssetData },
        { provide: GameDataService, useValue: mockGameData },
        { provide: GameSettingService, useValue: mockGameSett },
        { provide: LocalizationService, useValue: mockLocal },
        { provide: RedisService, useValue: mockRedis },
        { provide: GameDataTrxnService, useValue: mockGameDataTrxn },
        { provide: QueueService, useValue: mockQueue },
        {
          provide: AchievementProgressTrxnService,
          useValue: mockAchievementTrxn,
        },
      ],
    }).compile();

    service = module.get(AchievementProgressService);

    // Stub reward resolution (private path uses redis mget + gameData)
    jest
      .spyOn(service as any, 'resolveRewardsByRewardIds')
      .mockResolvedValue(new Map());
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getUserAchmts — WIN_IN_ROW streak reset display bug', () => {
    it('shows full progress on unlocked tiers when current streak value is 0', async () => {
      // Mirrors reported user: unlocked tiers 1+2, streak reset to 0
      mockRepo.findByUserId.mockResolvedValue(
        progressDoc('user-reported', {
          [AchievementTaskKey.WIN_IN_ROW]: {
            value: 0,
            unlockedTiers: [1, 2],
            unlockedAt: {
              '1': new Date('2026-08-19T13:13:05.077Z'),
              '2': new Date('2026-08-29T09:12:50.766Z'),
            },
          },
          [AchievementTaskKey.WIN_DUELS]: {
            value: 13,
            unlockedTiers: [1, 2],
            unlockedAt: {},
          },
        }),
      );

      const { data } = await service.getUserAchmts('user-reported');
      const winInRow = findTask(
        data,
        ACHIEVEMENT_MODE_IDENTITY.DriftDual,
        AchievementTaskKey.WIN_IN_ROW,
      );

      expect(winInRow).toBeDefined();
      const byTier = Object.fromEntries(
        winInRow!.achievements.map((a) => [a.tier, a]),
      );

      expect(byTier[1]).toMatchObject({
        progress: 2,
        requireAmount: 2,
        isCompleted: true,
        isNextReward: false,
      });
      expect(byTier[2]).toMatchObject({
        progress: 5,
        requireAmount: 5,
        isCompleted: true,
        isNextReward: false,
      });
      expect(byTier[3]).toMatchObject({
        progress: 0,
        requireAmount: 10,
        isCompleted: false,
        isNextReward: true,
      });
      expect(byTier[4].progress).toBe(0);
      expect(byTier[5].progress).toBe(0);
    });

    it('fills completed tiers when streak is mid-rebuild below prior unlock thresholds', async () => {
      // Unlocked 1+2 (2 and 5), current streak only 3 toward tier 3 (10)
      mockRepo.findByUserId.mockResolvedValue(
        progressDoc('user-mid', {
          [AchievementTaskKey.WIN_IN_ROW]: {
            value: 3,
            unlockedTiers: [1, 2],
            unlockedAt: {},
          },
        }),
      );

      const { data } = await service.getUserAchmts('user-mid');
      const winInRow = findTask(
        data,
        ACHIEVEMENT_MODE_IDENTITY.DriftDual,
        AchievementTaskKey.WIN_IN_ROW,
      )!;
      const byTier = Object.fromEntries(
        winInRow.achievements.map((a) => [a.tier, a]),
      );

      expect(byTier[1].progress).toBe(2);
      expect(byTier[1].isCompleted).toBe(true);
      expect(byTier[2].progress).toBe(5);
      expect(byTier[2].isCompleted).toBe(true);
      expect(byTier[3]).toMatchObject({
        progress: 3,
        isCompleted: false,
        isNextReward: true,
      });
    });

    it('keeps cumulative WIN_DUELS progress capped per tier', async () => {
      mockRepo.findByUserId.mockResolvedValue(
        progressDoc('user-duels', {
          [AchievementTaskKey.WIN_DUELS]: {
            value: 13,
            unlockedTiers: [1, 2],
            unlockedAt: {},
          },
        }),
      );

      const { data } = await service.getUserAchmts('user-duels');
      const duels = findTask(
        data,
        ACHIEVEMENT_MODE_IDENTITY.DriftDual,
        AchievementTaskKey.WIN_DUELS,
      )!;
      const byTier = Object.fromEntries(
        duels.achievements.map((a) => [a.tier, a]),
      );

      expect(byTier[1]).toMatchObject({ progress: 1, isCompleted: true });
      expect(byTier[2]).toMatchObject({ progress: 10, isCompleted: true });
      expect(byTier[3]).toMatchObject({
        progress: 13,
        requireAmount: 50,
        isCompleted: false,
        isNextReward: true,
      });
    });
  });

  describe('getUserAchmts — multi-user unlock scenarios', () => {
    const cases: Array<{
      name: string;
      userId: string;
      tasks: Partial<ReturnType<typeof createEmptyAchievementTasks>>;
      expect: Array<{
        mode: string;
        taskKey: AchievementTaskKey;
        tier: number;
        progress: number;
        isCompleted: boolean;
        isNextReward?: boolean;
      }>;
    }> = [
      {
        name: 'fresh user — all zero',
        userId: 'u-fresh',
        tasks: {},
        expect: [
          {
            mode: ACHIEVEMENT_MODE_IDENTITY.DriftDual,
            taskKey: AchievementTaskKey.WIN_IN_ROW,
            tier: 1,
            progress: 0,
            isCompleted: false,
            isNextReward: true,
          },
        ],
      },
      {
        name: 'streak at exactly tier-1 threshold',
        userId: 'u-exact-2',
        tasks: {
          [AchievementTaskKey.WIN_IN_ROW]: {
            value: 2,
            unlockedTiers: [1],
            unlockedAt: {},
          },
        },
        expect: [
          {
            mode: ACHIEVEMENT_MODE_IDENTITY.DriftDual,
            taskKey: AchievementTaskKey.WIN_IN_ROW,
            tier: 1,
            progress: 2,
            isCompleted: true,
          },
          {
            mode: ACHIEVEMENT_MODE_IDENTITY.DriftDual,
            taskKey: AchievementTaskKey.WIN_IN_ROW,
            tier: 2,
            progress: 2,
            isCompleted: false,
            isNextReward: true,
          },
        ],
      },
      {
        name: 'all five streak tiers unlocked then reset',
        userId: 'u-all-reset',
        tasks: {
          [AchievementTaskKey.WIN_IN_ROW]: {
            value: 0,
            unlockedTiers: [1, 2, 3, 4, 5],
            unlockedAt: {},
          },
        },
        expect: [
          {
            mode: ACHIEVEMENT_MODE_IDENTITY.DriftDual,
            taskKey: AchievementTaskKey.WIN_IN_ROW,
            tier: 1,
            progress: 2,
            isCompleted: true,
          },
          {
            mode: ACHIEVEMENT_MODE_IDENTITY.DriftDual,
            taskKey: AchievementTaskKey.WIN_IN_ROW,
            tier: 5,
            progress: 50,
            isCompleted: true,
          },
        ],
      },
      {
        name: 'elim unlocks with value still above thresholds',
        userId: 'u-elim',
        tasks: {
          [AchievementTaskKey.WIN_ELIMINATION]: {
            value: 9,
            unlockedTiers: [1],
            unlockedAt: {},
          },
          [AchievementTaskKey.STAY_TOP_2]: {
            value: 4,
            unlockedTiers: [1],
            unlockedAt: {},
          },
        },
        expect: [
          {
            mode: ACHIEVEMENT_MODE_IDENTITY.Eliminate,
            taskKey: AchievementTaskKey.WIN_ELIMINATION,
            tier: 1,
            progress: 1,
            isCompleted: true,
          },
          {
            mode: ACHIEVEMENT_MODE_IDENTITY.Eliminate,
            taskKey: AchievementTaskKey.WIN_ELIMINATION,
            tier: 2,
            progress: 9,
            isCompleted: false,
            isNextReward: true,
          },
          {
            mode: ACHIEVEMENT_MODE_IDENTITY.Eliminate,
            taskKey: AchievementTaskKey.STAY_TOP_2,
            tier: 1,
            progress: 1,
            isCompleted: true,
          },
          {
            mode: ACHIEVEMENT_MODE_IDENTITY.Eliminate,
            taskKey: AchievementTaskKey.STAY_TOP_2,
            tier: 2,
            progress: 4,
            isCompleted: false,
            isNextReward: true,
          },
        ],
      },
      {
        name: 'micro challenges unlocked while value equals tier-2',
        userId: 'u-micro',
        tasks: {
          [AchievementTaskKey.WIN_MICRO_CHALLENGES]: {
            value: 10,
            unlockedTiers: [1, 2],
            unlockedAt: {},
          },
        },
        expect: [
          {
            mode: ACHIEVEMENT_MODE_IDENTITY.FreeToPlay,
            taskKey: AchievementTaskKey.WIN_MICRO_CHALLENGES,
            tier: 1,
            progress: 1,
            isCompleted: true,
          },
          {
            mode: ACHIEVEMENT_MODE_IDENTITY.FreeToPlay,
            taskKey: AchievementTaskKey.WIN_MICRO_CHALLENGES,
            tier: 2,
            progress: 10,
            isCompleted: true,
          },
          {
            mode: ACHIEVEMENT_MODE_IDENTITY.FreeToPlay,
            taskKey: AchievementTaskKey.WIN_MICRO_CHALLENGES,
            tier: 3,
            progress: 10,
            isCompleted: false,
            isNextReward: true,
          },
        ],
      },
    ];

    it.each(cases)('$name', async (c) => {
      mockRepo.findByUserId.mockResolvedValue(progressDoc(c.userId, c.tasks));
      const { data } = await service.getUserAchmts(c.userId);

      for (const exp of c.expect) {
        const task = findTask(data, exp.mode, exp.taskKey);
        expect(task).toBeDefined();
        const ach = task!.achievements.find((a) => a.tier === exp.tier);
        expect(ach).toMatchObject({
          progress: exp.progress,
          isCompleted: exp.isCompleted,
          ...(exp.isNextReward !== undefined
            ? { isNextReward: exp.isNextReward }
            : {}),
        });
      }
    });
  });

  describe('updateWinInRow + newlyUnlockedTiers (progression persistence)', () => {
    it('resets streak value to 0 on loss without clearing unlock eligibility logic', async () => {
      const loss = await service.updateWinInRow(false, 5);
      expect(loss).toEqual({
        taskKey: AchievementTaskKey.WIN_IN_ROW,
        op: 'set',
        value: 0,
      });

      const win = await service.updateWinInRow(true, 4);
      expect(win).toEqual({
        taskKey: AchievementTaskKey.WIN_IN_ROW,
        op: 'set',
        value: 5,
      });
    });

    it('does not re-unlock already unlocked tiers when streak rebuilds', () => {
      const fam = catalog.data.find(
        (f) => f.taskKey === AchievementTaskKey.WIN_IN_ROW,
      )!;
      const newly = (service as any).newlyUnlockedTiers(
        fam,
        0,
        5,
        [1, 2],
      );
      expect(newly.map((t: { tier: number }) => t.tier)).toEqual([]);
    });

    it('unlocks only crossed thresholds on a fresh climb', () => {
      const fam = catalog.data.find(
        (f) => f.taskKey === AchievementTaskKey.WIN_IN_ROW,
      )!;
      const newly = (service as any).newlyUnlockedTiers(fam, 1, 5, []);
      expect(newly.map((t: { tier: number }) => t.tier)).toEqual([1, 2]);
    });
  });

  describe('ACH-002 Win in a row on server settlement (Achievements #7, MF10)', () => {
    const streakOf = (value: number) =>
      progressDoc('u1', {
        [AchievementTaskKey.WIN_IN_ROW]: {
          ...createEmptyAchievementTasks()[AchievementTaskKey.WIN_IN_ROW],
          value,
        },
      });
    const duel = (won: boolean, draw: boolean) =>
      service.recordServerMatchDetailed('u1', {
        mode: 'drift_duel',
        won,
        draw,
        position: won || draw ? 1 : 2,
      });
    const streakSet = () =>
      mockRepo.findOneAndUpdateByUserId.mock.calls
        .map(
          ([, update]) =>
            update?.$set?.[`tasks.${AchievementTaskKey.WIN_IN_ROW}.value`],
        )
        .filter((v) => v !== undefined);

    beforeEach(() => {
      mockRepo.findByUserId.mockResolvedValue(streakOf(3));
      mockRepo.findOneAndUpdateByUserId.mockResolvedValue(streakOf(3));
    });

    it('a win extends the run (3 → 4)', async () => {
      const d = await duel(true, false);
      expect(d[AchievementTaskKey.WIN_IN_ROW]).toEqual({ before: 3, after: 4 });
    });

    it('a draw keeps the run: the counter is not written', async () => {
      const d = await duel(false, true);
      expect(d[AchievementTaskKey.WIN_IN_ROW]).toBeUndefined();
      expect(streakSet()).toEqual([]);
    });

    it('a loss resets the run to 0', async () => {
      const d = await duel(false, false);
      expect(d[AchievementTaskKey.WIN_IN_ROW]).toEqual({ before: 3, after: 0 });
    });

    it('a quit (settled as a loss, not a draw) resets the run to 0', async () => {
      // planMatch: a Duel quitter → outcome loss, draw false (settle-plan.spec).
      const d = await duel(false, false);
      expect(streakSet()).toEqual([0]);
      expect(d[AchievementTaskKey.WIN_IN_ROW]?.after).toBe(0);
    });
  });

  describe('legacy DriftDual client settle (MF10)', () => {
    it('never writes ACH-002 Win in a row (it cannot tell a draw)', async () => {
      mockRepo.findByUserId.mockResolvedValue(progressDoc('u1', {}));
      const apply = jest
        .spyOn(service as any, 'applyProgressUpdates')
        .mockResolvedValue([]);
      await service.updateAchievement(
        { userId: 'u1', matchId: 'm1', position: 2, dnfReason: 0 } as never,
        { gameModeId: 'g1', gameModeIdentity: 'DriftDual' },
      );
      const updates = apply.mock.calls[0][1] as { taskKey: string }[];
      expect(
        updates.some((u) => u.taskKey === AchievementTaskKey.WIN_IN_ROW),
      ).toBe(false);
    });
  });

  describe('per-user view cache key (M14)', () => {
    // the admin app's per-user clear (DriftGameAdmin achievement-progress.service.ts)
    const adminPattern = (userId: string) =>
      new RegExp(`^achievement-progress:user:${userId}:lang:.+$`);
    let versions: Record<string, number>;
    let withConfig: AchievementProgressService;
    let defs: unknown[];

    beforeEach(async () => {
      versions = { ach_defs: 3, economy: 7 };
      defs = [];
      const config = {
        getActive: jest.fn((key: string) =>
          Promise.resolve({
            key,
            version: versions[key],
            payload:
              key === 'economy'
                ? { ach_tier_rc: 100 }
                : { achievements: defs },
          }),
        ),
      };
      const module: TestingModule = await Test.createTestingModule({
        providers: [
          AchievementProgressService,
          { provide: AchmtProgressRepository, useValue: mockRepo },
          { provide: AchievementService, useValue: mockAchmt },
          { provide: UserService, useValue: mockUser },
          { provide: GamemodeService, useValue: mockGamemode },
          { provide: MatchHistoryService, useValue: mockMatchHistory },
          { provide: AssetDataService, useValue: mockAssetData },
          { provide: GameDataService, useValue: mockGameData },
          { provide: GameSettingService, useValue: mockGameSett },
          { provide: LocalizationService, useValue: mockLocal },
          { provide: RedisService, useValue: mockRedis },
          { provide: GameDataTrxnService, useValue: mockGameDataTrxn },
          { provide: QueueService, useValue: mockQueue },
          {
            provide: AchievementProgressTrxnService,
            useValue: mockAchievementTrxn,
          },
          { provide: RemoteConfigService, useValue: config },
        ],
      }).compile();
      withConfig = module.get(AchievementProgressService);
      jest
        .spyOn(withConfig as any, 'resolveRewardsByRewardIds')
        .mockResolvedValue(new Map());
      mockRepo.findByUserId.mockResolvedValue(progressDoc('u1', {}));
    });

    const viewKeys = () =>
      mockRedis.set.mock.calls
        .map((c) => String(c[0]))
        .filter((k) => k.startsWith('achievement-progress:user:'));

    it('sits under the admin per-user clear pattern', async () => {
      await withConfig.getUserAchmts('u1');
      expect(viewKeys()).toHaveLength(1);
      expect(viewKeys()[0]).toMatch(adminPattern('u1'));
      expect(viewKeys()[0]).not.toMatch(adminPattern('u12'));
    });

    it('changes with the ach_defs / economy config version (no stale titles or RC)', async () => {
      await withConfig.getUserAchmts('u1');
      versions.economy = 8;
      await withConfig.getUserAchmts('u1');
      versions.ach_defs = 4;
      await withConfig.getUserAchmts('u1');
      const keys = viewKeys();
      expect(new Set(keys).size).toBe(3);
      keys.forEach((k) => expect(k).toMatch(adminPattern('u1')));
    });

    it('BF49 TC-897: tier thresholds come from ach_defs, not the legacy catalog', async () => {
      // GDD Achievements: ACH-002 Win in a row 2 / 3 / 5 / 7 / 10 (catalog: 2 / 5 / 10 / 20 / 50)
      defs = [
        {
          id: 'ACH-002',
          task_key: AchievementTaskKey.WIN_IN_ROW,
          mode: 'drift_duel',
          thresholds: [2, 3, 5, 7, 10],
          titles: ['TTL-019', 'TTL-020', 'TTL-021', 'TTL-022', 'TTL-023'],
        },
      ];
      mockRepo.findByUserId.mockResolvedValue(
        progressDoc('u1', {
          [AchievementTaskKey.WIN_IN_ROW]: {
            value: 4,
            unlockedTiers: [1, 2],
            unlockedAt: {},
          },
        } as never),
      );
      const { data } = await withConfig.getUserAchmts('u1');
      const task = findTask(
        data,
        ACHIEVEMENT_MODE_IDENTITY.DriftDual,
        AchievementTaskKey.WIN_IN_ROW,
      )!;
      expect(task.achievements.map((a) => a.requireAmount)).toEqual([
        2, 3, 5, 7, 10,
      ]);
      expect(task.achievements.map((a) => a.progress)).toEqual([
        2, 3, 4, 4, 4,
      ]);
      expect(task.achievements.map((a) => a.isCompleted)).toEqual([
        true, true, false, false, false,
      ]);
      expect(task.achievements[2].isNextReward).toBe(true);
      // a task with no def keeps the catalog's thresholds
      const duels = findTask(
        data,
        ACHIEVEMENT_MODE_IDENTITY.DriftDual,
        AchievementTaskKey.WIN_DUELS,
      )!;
      expect(duels.achievements.map((a) => a.requireAmount)).toEqual([
        1, 10, 50, 200, 500,
      ]);
    });

    describe('BF53 · TC-277: an earned tier stays earned after a loss', () => {
      const ach002 = {
        id: 'ACH-002',
        task_key: AchievementTaskKey.WIN_IN_ROW,
        mode: 'drift_duel',
        thresholds: [2, 3, 5, 7, 10],
        titles: ['TTL-019', 'TTL-020', 'TTL-021', 'TTL-022', 'TTL-023'],
      };
      // an in-memory progress doc the repo mock reads and writes
      let stored: ReturnType<typeof progressDoc>;
      const tierWrites = () =>
        mockRepo.findOneAndUpdateByUserId.mock.calls
          .map(([, u]) => u?.$addToSet)
          .filter(Boolean);
      const duel = (won: boolean) =>
        withConfig.recordServerMatchDetailed('u1', {
          mode: 'drift_duel',
          won,
          draw: false,
          position: won ? 1 : 2,
        });

      beforeEach(() => {
        defs = [ach002];
        stored = progressDoc('u1', {});
        mockRepo.findByUserId.mockImplementation(() =>
          Promise.resolve(structuredClone(stored)),
        );
        mockRepo.findOneAndUpdateByUserId.mockImplementation(
          (_u: string, update: Record<string, Record<string, unknown>>) => {
            const before = structuredClone(stored);
            for (const [path, v] of Object.entries(update.$set ?? {})) {
              const [, key, field, tier] = path.split('.');
              const t = stored.tasks[key as AchievementTaskKey];
              if (field === 'value') t.value = v as number;
              else if (field === 'unlockedAt') {
                (t.unlockedAt as Record<string, unknown>)[tier] = v;
              }
            }
            for (const [path, v] of Object.entries(update.$inc ?? {})) {
              const key = path.split('.')[1] as AchievementTaskKey;
              stored.tasks[key].value += v as number;
            }
            for (const [path, v] of Object.entries(update.$addToSet ?? {})) {
              const t = stored.tasks[path.split('.')[1] as AchievementTaskKey];
              const each = (v as { $each: number[] }).$each;
              t.unlockedTiers = [...new Set([...t.unlockedTiers, ...each])];
            }
            return Promise.resolve(before);
          },
        );
      });

      afterEach(() => {
        mockRepo.findByUserId.mockReset();
        mockRepo.findOneAndUpdateByUserId.mockReset();
      });

      it('2 wins in a row write Bronze; the loss after keeps Bronze and its title (Bronze 2 / 2 earned)', async () => {
        await duel(true);
        expect(tierWrites()).toEqual([]);
        await duel(true);
        expect(tierWrites()).toEqual([
          {
            [`tasks.${AchievementTaskKey.WIN_IN_ROW}.unlockedTiers`]: {
              $each: [1],
            },
          },
        ]);
        await duel(false);
        expect(stored.tasks[AchievementTaskKey.WIN_IN_ROW].value).toBe(0);
        expect(
          stored.tasks[AchievementTaskKey.WIN_IN_ROW].unlockedTiers,
        ).toEqual([1]);

        mockRepo.findByUserId.mockResolvedValue(stored);
        const { data } = await withConfig.getUserAchmts('u1');
        const task = findTask(
          data,
          ACHIEVEMENT_MODE_IDENTITY.DriftDual,
          AchievementTaskKey.WIN_IN_ROW,
        )!;
        expect(task.achievements.map((a) => a.isCompleted)).toEqual([
          true,
          false,
          false,
          false,
          false,
        ]);
        expect(task.achievements[0]).toMatchObject({
          progress: 2,
          titleId: 'TTL-019',
        });
        expect(task.achievements[1]).toMatchObject({
          progress: 0,
          isNextReward: true,
        });
      });

      it('a tier already held is not written again; the next one is (3 in a row → Silver)', async () => {
        stored.tasks[AchievementTaskKey.WIN_IN_ROW] = {
          value: 2,
          unlockedTiers: [1],
          unlockedAt: {},
        };
        await duel(true);
        expect(tierWrites()).toEqual([
          {
            [`tasks.${AchievementTaskKey.WIN_IN_ROW}.unlockedTiers`]: {
              $each: [2],
            },
          },
        ]);
        expect(
          stored.tasks[AchievementTaskKey.WIN_IN_ROW].unlockedTiers,
        ).toEqual([1, 2]);
      });

      it('a tier write that fails does not fail the settle', async () => {
        await duel(true);
        const write =
          mockRepo.findOneAndUpdateByUserId.getMockImplementation()!;
        mockRepo.findOneAndUpdateByUserId
          .mockImplementationOnce(write)
          .mockRejectedValueOnce(new Error('down'));
        const d = await duel(true);
        expect(d[AchievementTaskKey.WIN_IN_ROW]).toEqual({
          before: 1,
          after: 2,
        });
        expect(
          stored.tasks[AchievementTaskKey.WIN_IN_ROW].unlockedTiers,
        ).toEqual([]);
      });
    });

    it('is the key a progress change clears', async () => {
      await withConfig.getUserAchmts('u1');
      const [key] = viewKeys();
      await (withConfig as any).invalidateUserCache('u1');
      expect(mockRedis.del.mock.calls.map((c) => c[0])).toContain(key);
    });
  });

  describe('BF29 · ACH-002 Win in a row (Achievements R7)', () => {
    const streakAfter = async (
      prev: number,
      match: { won: boolean; draw?: boolean },
    ) => {
      const doc = progressDoc('u-streak', {
        [AchievementTaskKey.WIN_IN_ROW]: {
          value: prev,
          unlockedTiers: [],
          unlockedAt: {},
        },
      });
      mockRepo.findByUserId.mockResolvedValue(doc);
      mockRepo.findOneAndUpdateByUserId.mockResolvedValue(doc);
      const detail = await service.recordServerMatchDetailed('u-streak', {
        mode: 'drift_duel',
        won: match.won,
        draw: match.draw ?? false,
        position: match.won ? 1 : 2,
      });
      return detail[AchievementTaskKey.WIN_IN_ROW]?.after ?? prev;
    };

    it('a win adds 1, a draw keeps the run, a loss or a quit resets it', async () => {
      expect(await streakAfter(3, { won: true })).toBe(4);
      expect(await streakAfter(3, { won: false, draw: true })).toBe(3);
      expect(await streakAfter(3, { won: false })).toBe(0); // loss
      // a quit settles as a non-win, non-draw Drift Duel row
      expect(await streakAfter(3, { won: false, draw: false })).toBe(0);
    });
  });
});
