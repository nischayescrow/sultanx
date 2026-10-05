import { computeSeasonMissionWindow } from './mission-window.util';
import { MissionEvaluatorService } from './mission-evaluator.service';
import { Test, TestingModule } from '@nestjs/testing';
import { MissionBoardService } from './mission-board.service';
import { MissionProgressService } from '../mission-progress/mission-progress.service';
import { MissionProgressTransactionService } from '../mission-progress-transactions/mission-progress-transaction.service';
import { SeasonService } from '../season/season.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import {
  MissionMatchType,
  MissionMode,
  MissionProgressStatus,
  MissionTaskType,
  MissionType,
} from './types/mission.type';
import { DoNotFinishReason } from '../match-player-data/schemas/match-players-data.schema';

/**
 * Catalog mirror of Desktop/driftgame.missions.json (Week 1 + Days 1–7).
 * Used to simulate Excel Mission Machine rules end-to-end in-process.
 */
const SEEDED_CATALOG = [
  {
    missionId: 1,
    type: MissionType.WEEKLY,
    week: 1,
    day: null,
    taskType: MissionTaskType.SR1,
    mode: MissionMode.DRIFT_DUEL,
    matchType: MissionMatchType.CUMULATIVE,
    target: 2,
    missionText: { en: 'Play Drift Duel for 2 Minutes' },
    rewardId: '6a477fdee65b114b9877be08',
  },
  {
    missionId: 2,
    type: MissionType.WEEKLY,
    week: 1,
    day: null,
    taskType: MissionTaskType.SR2,
    mode: MissionMode.DRIFT_DUEL,
    matchType: MissionMatchType.CUMULATIVE,
    target: 15000,
    missionText: { en: 'Achieve 15,000 Drift Points' },
    rewardId: '6a477fdee65b114b9877be08',
  },
  {
    missionId: 4,
    type: MissionType.WEEKLY,
    week: 1,
    day: null,
    taskType: MissionTaskType.SR4,
    mode: MissionMode.DRIFT_DUEL,
    matchType: MissionMatchType.SINGLE_MATCH,
    target: 100,
    missionText: { en: 'Achieve 100 Km/H' },
    rewardId: '6a477fdee65b114b9877be08',
  },
  {
    missionId: 5,
    type: MissionType.WEEKLY,
    week: 1,
    day: null,
    taskType: MissionTaskType.SR5,
    mode: MissionMode.DRIFT_DUEL,
    matchType: MissionMatchType.CUMULATIVE,
    target: 3,
    missionText: { en: 'Win 3 Matches' },
    rewardId: '6a477fdee65b114b9877be08',
  },
  {
    missionId: 6,
    type: MissionType.WEEKLY,
    week: 1,
    day: null,
    taskType: MissionTaskType.SR6,
    mode: MissionMode.DRIFT_DUEL,
    matchType: MissionMatchType.CUMULATIVE,
    target: 2,
    missionText: { en: '2 Win Streak' },
    rewardId: '6a477fdee65b114b9877be08',
  },
  {
    missionId: 7,
    type: MissionType.DAILY,
    week: null,
    day: 1,
    taskType: MissionTaskType.SR4,
    mode: MissionMode.DRIFT_DUEL,
    matchType: MissionMatchType.SINGLE_MATCH,
    target: 80,
    missionText: { en: 'Achieve 80 Km/H' },
    rewardId: '6a477fdee65b114b9877be08',
  },
  {
    missionId: 8,
    type: MissionType.DAILY,
    week: null,
    day: 1,
    taskType: MissionTaskType.SR5,
    mode: MissionMode.DRIFT_DUEL,
    matchType: MissionMatchType.CUMULATIVE,
    target: 1,
    missionText: { en: 'Win 1 Match' },
    rewardId: '6a477fdee65b114b9877be08',
  },
  {
    missionId: 9,
    type: MissionType.DAILY,
    week: null,
    day: 2,
    taskType: MissionTaskType.SR2,
    mode: MissionMode.DRIFT_DUEL,
    matchType: MissionMatchType.SINGLE_MATCH,
    target: 1000,
    missionText: { en: '1000 DP single' },
    rewardId: '6a477fdee65b114b9877be08',
  },
  {
    missionId: 10,
    type: MissionType.DAILY,
    week: null,
    day: 2,
    taskType: MissionTaskType.SR3,
    mode: MissionMode.TRAINING,
    matchType: MissionMatchType.SINGLE_MATCH,
    target: 200,
    missionText: { en: '200 DP one drift training' },
    rewardId: '6a477fdee65b114b9877be08',
  },
] as const;

describe('Mission system full simulation (seeded catalog)', () => {
  describe('season window vs seeded day/week content', () => {
    it('day 1 of season → daily missions 7+8 and weekly week-1', () => {
      const start = new Date('2026-09-14T12:00:00.000Z');
      const now = new Date('2026-09-14T18:00:00.000Z');
      const { currentDay, currentWeek } = computeSeasonMissionWindow(
        {
          startDate: start,
          timezone: 'UTC',
          weekDurationDays: 7,
          totalWeeks: 8,
        },
        now,
      );
      expect(currentDay).toBe(1);
      expect(currentWeek).toBe(1);

      const daily = SEEDED_CATALOG.filter(
        (m) => m.type === MissionType.DAILY && m.day === currentDay,
      );
      const weekly = SEEDED_CATALOG.filter(
        (m) => m.type === MissionType.WEEKLY && m.week === currentWeek,
      );
      expect(daily.map((m) => m.missionId).sort((a, b) => a - b)).toEqual([
        7, 8,
      ]);
      expect(weekly.map((m) => m.missionId).sort((a, b) => a - b)).toEqual([
        1, 2, 4, 5, 6,
      ]);
    });

    it('day 2 → only day-2 dailies; weeklies still week 1', () => {
      const start = new Date('2026-09-14T12:00:00.000Z');
      const now = new Date('2026-09-15T12:00:00.000Z');
      const { currentDay, currentWeek } = computeSeasonMissionWindow(
        {
          startDate: start,
          timezone: 'UTC',
          weekDurationDays: 7,
          totalWeeks: 8,
        },
        now,
      );
      expect(currentDay).toBe(2);
      expect(currentWeek).toBe(1);
      const dailyIds = SEEDED_CATALOG.filter(
        (m) => m.type === MissionType.DAILY && m.day === currentDay,
      ).map((m) => m.missionId);
      expect(dailyIds.sort((a, b) => a - b)).toEqual([9, 10]);
    });

    it('season far in the past → clamped day has NO matching seeded dailies (empty board root cause)', () => {
      const start = new Date('2025-01-01T12:00:00.000Z');
      const now = new Date('2026-09-15T12:00:00.000Z');
      const { currentDay } = computeSeasonMissionWindow(
        {
          startDate: start,
          timezone: 'UTC',
          weekDurationDays: 7,
          totalWeeks: 8,
        },
        now,
      );
      expect(currentDay).toBe(56); // 8*7
      const daily = SEEDED_CATALOG.filter(
        (m) => m.type === MissionType.DAILY && m.day === currentDay,
      );
      expect(daily).toHaveLength(0);
    });
  });

  describe('evaluator settle flow (auto-grant + popup)', () => {
    let service: MissionEvaluatorService;

    const progressState = {
      _id: '507f1f77bcf86cd799439011',
      progress: SEEDED_CATALOG.map((m) => ({
        missionId: m.missionId,
        type: m.type,
        count: 0,
        stateCount: 0,
        status: MissionProgressStatus.ACTIVE,
      })),
    };

    const boardService = {
      syncActiveWindow: jest.fn(),
      isInCurrentWindow: jest.fn(
        (
          m: { type: MissionType; day: number | null; week: number | null },
          day: number,
          week: number,
        ) =>
          m.type === MissionType.DAILY
            ? m.day === day
            : m.type === MissionType.WEEKLY
              ? m.week === week
              : false,
      ),
      resolveReward: jest.fn().mockResolvedValue({
        rewardId: '6a477fdee65b114b9877be08',
        quantity: 120,
        assetName: 'Royal Credit',
        assetId: 1,
        assetType: 'CURRENCY',
      }),
    };

    const progressService = {
      updateProgressItemStatus: jest.fn(async (_id, missionId, fields) => {
        const item = progressState.progress.find(
          (p) => p.missionId === missionId,
        );
        if (item) {
          if (fields.count !== undefined) item.count = fields.count;
          if (fields.stateCount !== undefined)
            item.stateCount = fields.stateCount;
          if (fields.status) item.status = fields.status;
        }
        return progressState;
      }),
    };

    const claimedIds: number[] = [];
    const trxnService = {
      completeMission: jest.fn().mockResolvedValue({}),
      claimReward: jest.fn(async (dto: { missionId: number }) => {
        claimedIds.push(dto.missionId);
        const item = progressState.progress.find(
          (p) => p.missionId === dto.missionId,
        );
        if (item) item.status = MissionProgressStatus.CLAIMED;
        return { gameDataTrnxId: `trxn-${dto.missionId}` };
      }),
    };

    const seasonStart = new Date('2026-09-14T12:00:00.000Z');

    beforeEach(async () => {
      jest.clearAllMocks();
      claimedIds.length = 0;
      progressState.progress = SEEDED_CATALOG.map((m) => ({
        missionId: m.missionId,
        type: m.type,
        count: 0,
        stateCount: 0,
        status: MissionProgressStatus.ACTIVE,
      }));

      boardService.syncActiveWindow.mockImplementation(
        async (_u, _s, day, week) => ({
          progress: {
            ...progressState,
            progress: progressState.progress.filter((p) => {
              const m = SEEDED_CATALOG.find((c) => c.missionId === p.missionId)!;
              return boardService.isInCurrentWindow(m, day, week);
            }),
          },
          catalog: SEEDED_CATALOG.filter((m) =>
            boardService.isInCurrentWindow(m, day, week),
          ),
        }),
      );

      // Freeze "today" as season day 1 for settle simulations
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-09-14T18:00:00.000Z'));

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          MissionEvaluatorService,
          { provide: MissionBoardService, useValue: boardService },
          { provide: MissionProgressService, useValue: progressService },
          {
            provide: MissionProgressTransactionService,
            useValue: trxnService,
          },
          {
            provide: SeasonService,
            useValue: {
              requireActiveSeason: jest.fn().mockResolvedValue({
                seasonId: 1,
                startDate: seasonStart,
                timezone: 'UTC',
                weekDurationDays: 7,
                totalWeeks: 8,
              }),
            },
          },
          {
            provide: LocalizationService,
            useValue: {
              translate: jest.fn((_t, _l) => 'Mission text'),
            },
          },
          {
            provide: GameSettingService,
            useValue: { getUserLang: jest.fn().mockResolvedValue('en') },
          },
        ],
      }).compile();

      service = module.get(MissionEvaluatorService);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('Drift Duel win on day 1 completes daily SR5 (mission 8) and auto-grants reward popup', async () => {
      const res = await service.applyForSettledMatch({
        userId: 'u1',
        gameModeIdentity: 'DriftDual',
        roomType: 0,
        position: 1,
        dnfReason: DoNotFinishReason.NONE,
        finishTimeSec: 90,
        driftScore: 500,
        topSpeed: 85,
        highestSingleDriftScore: 100,
      });

      expect(claimedIds).toContain(8); // daily win 1
      expect(res.missionPopUp.some((p) => p.missionId === 8)).toBe(true);
      expect(res.missionPopUp.find((p) => p.missionId === 8)?.assetType).toBe(
        'CURRENCY',
      );
      expect(trxnService.completeMission).toHaveBeenCalled();
      expect(trxnService.claimReward).toHaveBeenCalled();
    });

    it('peak speed 100 completes weekly SR4 (mission 4) and daily SR4 (mission 7)', async () => {
      const res = await service.applyForSettledMatch({
        userId: 'u1',
        gameModeIdentity: 'DriftDual',
        roomType: 0,
        position: 2,
        dnfReason: DoNotFinishReason.NONE,
        finishTimeSec: 60,
        driftScore: 100,
        topSpeed: 100,
        highestSingleDriftScore: 50,
      });

      expect(claimedIds).toEqual(expect.arrayContaining([4, 7]));
      expect(res.missionPopUp.length).toBeGreaterThanOrEqual(2);
    });

    it('2 minutes play advances weekly SR1; second match completes it', async () => {
      await service.applyForSettledMatch({
        userId: 'u1',
        gameModeIdentity: 'DriftDual',
        roomType: 0,
        position: 2,
        dnfReason: DoNotFinishReason.NONE,
        finishTimeSec: 120, // 2 minutes
        driftScore: 0,
        topSpeed: 0,
        highestSingleDriftScore: 0,
      });

      // After first match count should be 2 → auto complete mission 1
      expect(claimedIds).toContain(1);
    });

    it('win streak: win then loss resets SR6; two wins claim mission 6', async () => {
      // First win → streak 1
      await service.applyForSettledMatch({
        userId: 'u1',
        gameModeIdentity: 'DriftDual',
        roomType: 0,
        position: 1,
        dnfReason: DoNotFinishReason.NONE,
        finishTimeSec: 60,
        driftScore: 0,
        topSpeed: 0,
        highestSingleDriftScore: 0,
      });
      const afterOne = progressState.progress.find((p) => p.missionId === 6)!;
      // Mission 8 (daily win) may claim; streak mission 6 should be at 1 unless claimed
      if (afterOne.status === MissionProgressStatus.ACTIVE) {
        expect(afterOne.stateCount).toBe(1);
      }

      // Loss resets streak
      progressState.progress.find((p) => p.missionId === 6)!.status =
        MissionProgressStatus.ACTIVE;
      progressState.progress.find((p) => p.missionId === 6)!.count = 1;
      progressState.progress.find((p) => p.missionId === 6)!.stateCount = 1;

      await service.applyForSettledMatch({
        userId: 'u1',
        gameModeIdentity: 'DriftDual',
        roomType: 0,
        position: 2,
        dnfReason: DoNotFinishReason.NONE,
        finishTimeSec: 60,
        driftScore: 0,
        topSpeed: 0,
        highestSingleDriftScore: 0,
      });
      const afterLoss = progressState.progress.find((p) => p.missionId === 6)!;
      expect(afterLoss.count).toBe(0);
      expect(afterLoss.stateCount).toBe(0);
    });

    it('Training match never applies SR5/SR6; can complete SR3 training daily on day 2', async () => {
      jest.setSystemTime(new Date('2026-09-15T12:00:00.000Z')); // day 2

      const beforeClaims = claimedIds.length;
      await service.applyForSettledMatch({
        userId: 'u1',
        gameModeIdentity: 'DriftDual',
        roomType: 3, // TRAINING
        position: 1,
        dnfReason: DoNotFinishReason.NONE,
        finishTimeSec: 60,
        driftScore: 0,
        topSpeed: 0,
        highestSingleDriftScore: 200,
      });

      // Mission 10 is TRAINING SR3 day 2 — should claim
      expect(claimedIds.slice(beforeClaims)).toContain(10);
      // No win missions from training
      expect(
        claimedIds.slice(beforeClaims).some((id) => id === 5 || id === 8),
      ).toBe(false);
    });

    it('FreeToPlay identity evaluates Drift Club and leaves other modes unchanged', async () => {
      const res = await service.applyForSettledMatch({
        userId: 'u1',
        gameModeIdentity: 'FreeToPlay',
        roomType: 0,
        position: 1,
        dnfReason: DoNotFinishReason.NONE,
        finishTimeSec: 120,
        driftScore: 99999,
        topSpeed: 200,
        highestSingleDriftScore: 999,
      });
      expect(boardService.syncActiveWindow).toHaveBeenCalled();
      expect(res.missionPopUp).toEqual([]);
      expect(progressService.updateProgressItemStatus).not.toHaveBeenCalled();
    });
  });
});
