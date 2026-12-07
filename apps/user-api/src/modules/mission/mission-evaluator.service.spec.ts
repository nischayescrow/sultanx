import { Test, TestingModule } from '@nestjs/testing';
import { MissionEvaluatorService } from './mission-evaluator.service';
import { MissionBoardService } from './mission-board.service';
import { MissionProgressService } from '../mission-progress/mission-progress.service';
import { MissionProgressTransactionService } from '../mission-progress-transactions/mission-progress-transaction.service';
import { SeasonService } from '../season/season.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import {
  MissionMatchType,
  MissionMode,
  MissionTaskType,
  MissionType,
  resolveMissionModeFromMatch,
  toProgressUnits,
} from './types/mission.type';

describe('MissionEvaluatorService', () => {
  let service: MissionEvaluatorService;

  const boardService = {
    syncActiveWindow: jest.fn(),
    isInCurrentWindow: jest.fn().mockReturnValue(true),
    resolveReward: jest.fn().mockResolvedValue({
      rewardId: 'r1',
      quantity: 120,
      assetName: 'Royal Credit',
      assetId: 1,
      assetType: 'CURRENCY',
    }),
  };

  const progressService = {
    updateProgressItemStatus: jest.fn(),
  };

  const trxnService = {
    completeMission: jest.fn().mockResolvedValue({}),
    claimReward: jest.fn().mockResolvedValue({ gameDataTrnxId: 't1' }),
  };

  const seasonService = {
    requireActiveSeason: jest.fn().mockResolvedValue({
      seasonId: 1,
      startDate: new Date(),
      totalWeeks: 8,
    }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MissionEvaluatorService,
        { provide: MissionBoardService, useValue: boardService },
        { provide: MissionProgressService, useValue: progressService },
        {
          provide: MissionProgressTransactionService,
          useValue: trxnService,
        },
        { provide: SeasonService, useValue: seasonService },
        {
          provide: LocalizationService,
          useValue: { translate: jest.fn().mockReturnValue('Play') },
        },
        {
          provide: GameSettingService,
          useValue: { getUserLang: jest.fn().mockResolvedValue('en') },
        },
      ],
    }).compile();

    service = module.get(MissionEvaluatorService);
  });

  describe('applyTaskProgress', () => {
    it('SR1 sums play seconds: two 1:30 matches = 3:00 (Mission Machine #1)', () => {
      const sr1 = toProgressUnits({
        taskType: MissionTaskType.SR1,
        matchType: MissionMatchType.CUMULATIVE,
        target: 20,
      });
      expect(sr1.target).toBe(1_200);
      const play = (count: number) =>
        service.applyTaskProgress({
          mission: sr1,
          count,
          stateCount: 0,
          isWin: false,
          playSeconds: 90,
          driftScore: 0,
          topSpeed: 0,
          highestSingleDriftScore: 0,
        }).count;
      expect(play(play(0))).toBe(180);
    });

    it('SR1 keeps the seconds a whole-minute count would drop (3:40 = 220 s)', () => {
      const next = service.applyTaskProgress({
        mission: toProgressUnits({
          taskType: MissionTaskType.SR1,
          matchType: MissionMatchType.CUMULATIVE,
          target: 20,
        }),
        count: 0,
        stateCount: 0,
        isWin: false,
        playSeconds: 220,
        driftScore: 0,
        topSpeed: 0,
        highestSingleDriftScore: 0,
      });
      expect(next.count).toBe(220);
    });

    it('toProgressUnits converts only SR1 targets (minutes → seconds)', () => {
      expect(
        toProgressUnits({ taskType: MissionTaskType.SR1, target: 45 }).target,
      ).toBe(2_700);
      expect(
        toProgressUnits({ taskType: MissionTaskType.SR2, target: 45 }).target,
      ).toBe(45);
    });

    it('SR2 single match takes max DP', () => {
      const next = service.applyTaskProgress({
        mission: {
          taskType: MissionTaskType.SR2,
          matchType: MissionMatchType.SINGLE_MATCH,
          target: 8000,
        },
        count: 1000,
        stateCount: 0,
        isWin: false,
        playSeconds: 0,
        driftScore: 5000,
        topSpeed: 0,
        highestSingleDriftScore: 0,
      });
      expect(next.count).toBe(5000);
    });

    it('SR6 keeps the streak on a draw (Mission Machine SR6, 2026-10-22)', () => {
      const next = service.applyTaskProgress({
        mission: {
          taskType: MissionTaskType.SR6,
          matchType: MissionMatchType.CUMULATIVE,
          target: 3,
        },
        count: 2,
        stateCount: 2,
        isWin: false,
        isDraw: true,
        playSeconds: 0,
        driftScore: 0,
        topSpeed: 0,
        highestSingleDriftScore: 0,
      });
      expect(next).toEqual({ count: 2, stateCount: 2 });
    });

    it('SR6 resets streak on loss', () => {
      const next = service.applyTaskProgress({
        mission: {
          taskType: MissionTaskType.SR6,
          matchType: MissionMatchType.CUMULATIVE,
          target: 3,
        },
        count: 2,
        stateCount: 2,
        isWin: false,
        playSeconds: 0,
        driftScore: 0,
        topSpeed: 0,
        highestSingleDriftScore: 0,
      });
      expect(next).toEqual({ count: 0, stateCount: 0 });
    });

    const base = {
      playSeconds: 0,
      driftScore: 0,
      topSpeed: 0,
      highestSingleDriftScore: 0,
    };

    it('SR5 Elimination counts a top-2 finish, not only a win (Mission Machine R5, MF5)', () => {
      const sr5 = {
        taskType: MissionTaskType.SR5,
        matchType: MissionMatchType.CUMULATIVE,
        target: 4,
      };
      // 2nd place in a 5-player Elimination lobby.
      expect(
        service.applyTaskProgress({
          ...base,
          mission: sr5,
          count: 1,
          stateCount: 0,
          isWin: false,
          mode: MissionMode.ELIMINATION,
          isTop2: true,
        }).count,
      ).toBe(2);
      // 3rd place: no count.
      expect(
        service.applyTaskProgress({
          ...base,
          mission: sr5,
          count: 1,
          stateCount: 0,
          isWin: false,
          mode: MissionMode.ELIMINATION,
          isTop2: false,
        }).count,
      ).toBe(1);
      // Drift Duel SR5 stays "win n matches".
      expect(
        service.applyTaskProgress({
          ...base,
          mission: sr5,
          count: 1,
          stateCount: 0,
          isWin: false,
          mode: MissionMode.DRIFT_DUEL,
          isTop2: true,
        }).count,
      ).toBe(1);
    });

    it('SR6 counts Drift Duel only: an Elimination match neither extends nor resets the streak (R6, MF5)', () => {
      const sr6 = {
        taskType: MissionTaskType.SR6,
        matchType: MissionMatchType.CUMULATIVE,
        target: 3,
      };
      for (const isWin of [true, false]) {
        expect(
          service.applyTaskProgress({
            ...base,
            mission: sr6,
            count: 2,
            stateCount: 2,
            isWin,
            mode: MissionMode.ELIMINATION,
          }),
        ).toEqual({ count: 2, stateCount: 2 });
      }
      expect(
        service.applyTaskProgress({
          ...base,
          mission: sr6,
          count: 2,
          stateCount: 2,
          isWin: true,
          mode: MissionMode.DRIFT_DUEL,
        }),
      ).toEqual({ count: 3, stateCount: 3 });
    });

    it('SR4 completes when peak reaches target', () => {
      const next = service.applyTaskProgress({
        mission: {
          taskType: MissionTaskType.SR4,
          matchType: MissionMatchType.SINGLE_MATCH,
          target: 120,
        },
        count: 0,
        stateCount: 0,
        isWin: false,
        playSeconds: 0,
        driftScore: 0,
        topSpeed: 130,
        highestSingleDriftScore: 0,
      });
      expect(next.count).toBe(120);
    });
  });

  it('applyForSettledMatch auto-grants when target reached', async () => {
    boardService.syncActiveWindow.mockResolvedValueOnce({
      progress: {
        _id: 'p1',
        progress: [
          {
            missionId: 101,
            type: MissionType.DAILY,
            count: 0,
            stateCount: 0,
            status: 'ACTIVE',
          },
        ],
      },
      catalog: [
        {
          missionId: 101,
          type: MissionType.DAILY,
          taskType: MissionTaskType.SR5,
          mode: MissionMode.DRIFT_DUEL,
          matchType: MissionMatchType.CUMULATIVE,
          target: 1,
          missionText: { en: 'Win 1' },
          rewardId: 'r1',
          day: 1,
          week: null,
        },
      ],
    });

    // M23: the auto-claim credits the mission's BPXP on the active pass
    trxnService.claimReward.mockResolvedValueOnce({
      gameDataTrnxId: 't1',
      bpxp: { passId: 'S1', bpxp: 130 },
    });
    const res = await service.applyForSettledMatch({
      userId: 'u1',
      gameModeIdentity: 'DriftDual',
      roomType: 0,
      position: 1,
      dnfReason: 0,
      finishTimeSec: 120,
      driftScore: 100,
      topSpeed: 80,
      highestSingleDriftScore: 50,
    });

    expect(progressService.updateProgressItemStatus).toHaveBeenCalledWith(
      'p1',
      101,
      expect.objectContaining({
        status: 'COMPLETED',
        count: 1,
      }),
    );
    expect(trxnService.completeMission).toHaveBeenCalled();
    expect(trxnService.claimReward).toHaveBeenCalled();
    expect(res.missionPopUp).toHaveLength(1);
    expect(res.missionPopUp[0].missionId).toBe(101);
    expect(res.changes[0].bpxp).toBe(130);   // → progress.bpxp (PST-10)
  });

  it('server settle: SR1 adds the match seconds; 20:00 completes at 1,200 s', async () => {
    const catalog = [
      toProgressUnits({
        missionId: 102,
        type: MissionType.DAILY,
        taskType: MissionTaskType.SR1,
        mode: MissionMode.DRIFT_DUEL,
        matchType: MissionMatchType.CUMULATIVE,
        target: 20,
        missionText: { en: 'Play 20' },
        rewardId: 'r1',
        day: 1,
        week: null,
      }),
    ];
    const settle = (count: number, playSeconds: number) => {
      boardService.syncActiveWindow.mockResolvedValueOnce({
        progress: {
          _id: 'p1',
          progress: [
            {
              missionId: 102,
              type: MissionType.DAILY,
              count,
              stateCount: 0,
              status: 'ACTIVE',
            },
          ],
        },
        catalog,
      });
      return service.applyForSettledMatch({
        userId: 'u1',
        gameModeIdentity: 'DriftDual',
        roomType: 0,
        position: 2,
        dnfReason: 0,
        finishTimeSec: playSeconds,
        driftScore: 0,
        topSpeed: 0,
        highestSingleDriftScore: 0,
        serverSettle: true,
        isDraw: false,
        isTop2: true,
        playSeconds,
      });
    };

    const first = await settle(0, 90);
    expect(first.changes[0]).toMatchObject({
      task: 'SR1',
      before: 0,
      after: 90,
      target: 1_200,
      completed: false,
    });
    const second = await settle(90, 90);
    expect(second.changes[0]).toMatchObject({ before: 90, after: 180 });
    expect(trxnService.completeMission).not.toHaveBeenCalled();

    const last = await settle(1_140, 75);
    expect(last.changes[0]).toMatchObject({ after: 1_200, completed: true });
    expect(trxnService.completeMission).toHaveBeenCalled();
  });

  it('repairs an ACTIVE row already at the target without new progress', async () => {
    boardService.syncActiveWindow.mockResolvedValueOnce({
      progress: {
        _id: 'p1',
        progress: [
          {
            missionId: 101,
            type: MissionType.DAILY,
            count: 1,
            stateCount: 0,
            status: 'ACTIVE',
          },
        ],
      },
      catalog: [
        {
          missionId: 101,
          type: MissionType.DAILY,
          taskType: MissionTaskType.SR5,
          mode: MissionMode.DRIFT_DUEL,
          matchType: MissionMatchType.CUMULATIVE,
          target: 1,
          missionText: { en: 'Win 1' },
          rewardId: 'r1',
          day: 1,
          week: null,
        },
      ],
    });

    const res = await service.applyForSettledMatch({
      userId: 'u1',
      gameModeIdentity: 'DriftDual',
      roomType: 0,
      position: 2,
      dnfReason: 0,
      finishTimeSec: 60,
      driftScore: 0,
      topSpeed: 0,
      highestSingleDriftScore: 0,
    });

    expect(progressService.updateProgressItemStatus).toHaveBeenCalledWith(
      'p1',
      101,
      expect.objectContaining({
        status: 'COMPLETED',
        count: 1,
      }),
    );
    expect(trxnService.completeMission).toHaveBeenCalled();
    expect(trxnService.claimReward).toHaveBeenCalled();
    // the claim answered no BPXP (no active pass) → no Pass step
    expect(res.changes[0].bpxp).toBeNull();
  });

  it('FreeToPlay identity saves Drift Club mission progress', async () => {
    boardService.syncActiveWindow.mockResolvedValueOnce({
      progress: {
        _id: 'p1',
        progress: [
          {
            missionId: 201,
            type: MissionType.DAILY,
            count: 0,
            stateCount: 0,
            status: 'ACTIVE',
          },
        ],
      },
      catalog: [
        {
          missionId: 201,
          type: MissionType.DAILY,
          taskType: MissionTaskType.SR2,
          mode: MissionMode.DRIFT_CLUB,
          matchType: MissionMatchType.CUMULATIVE,
          target: 5000,
          missionText: { en: 'Drift Club DP' },
          rewardId: 'r1',
          day: 1,
          week: null,
        },
      ],
    });

    const res = await service.applyForSettledMatch({
      userId: 'u1',
      gameModeIdentity: 'FreeToPlay',
      roomType: 0,
      position: 2,
      dnfReason: 0,
      finishTimeSec: 90,
      driftScore: 1200,
      topSpeed: 80,
      highestSingleDriftScore: 400,
    });

    expect(progressService.updateProgressItemStatus).toHaveBeenCalledWith(
      'p1',
      201,
      expect.objectContaining({
        status: 'ACTIVE',
        count: 1200,
      }),
    );
    expect(trxnService.completeMission).not.toHaveBeenCalled();
    expect(res.missionPopUp).toEqual([]);
  });

  it('legacy FREE_PLAY catalog rows still progress as Drift Club', async () => {
    boardService.syncActiveWindow.mockResolvedValueOnce({
      progress: {
        _id: 'p1',
        progress: [
          {
            missionId: 202,
            type: MissionType.DAILY,
            count: 0,
            stateCount: 0,
            status: 'ACTIVE',
          },
        ],
      },
      catalog: [
        {
          missionId: 202,
          type: MissionType.DAILY,
          taskType: MissionTaskType.SR2,
          mode: 'FREE_PLAY',
          matchType: MissionMatchType.CUMULATIVE,
          target: 1000,
          missionText: { en: 'Legacy Drift Club' },
          rewardId: 'r1',
          day: 1,
          week: null,
        },
      ],
    });

    const res = await service.applyForSettledMatch({
      userId: 'u1',
      gameModeIdentity: 'FreeToPlay',
      roomType: 0,
      position: 1,
      dnfReason: 0,
      finishTimeSec: 60,
      driftScore: 1000,
      topSpeed: 0,
      highestSingleDriftScore: 0,
    });

    expect(trxnService.completeMission).toHaveBeenCalled();
    expect(res.missionPopUp).toHaveLength(1);
    expect(res.missionPopUp[0].missionId).toBe(202);
  });

  it('Custom Rooms give no mission credit: roomType 1 / 2 or a private room (Room System R2)', async () => {
    for (const room of [
      { roomType: 1 },
      { roomType: 2 },
      { roomType: 0, isPrivateRoom: true },
    ]) {
      const res = await service.applyForSettledMatch({
        userId: 'u1',
        gameModeIdentity: 'FreeToPlay',
        ...room,
        position: 1,
        dnfReason: 0,
        finishTimeSec: 600,
        driftScore: 5000,
        topSpeed: 120,
        highestSingleDriftScore: 900,
      });
      expect(res).toEqual({ missionPopUp: [], changes: [] });
    }
    expect(boardService.syncActiveWindow).not.toHaveBeenCalled();
    expect(progressService.updateProgressItemStatus).not.toHaveBeenCalled();
    expect(trxnService.completeMission).not.toHaveBeenCalled();
    expect(trxnService.claimReward).not.toHaveBeenCalled();
  });

  it('resolveMissionModeFromMatch: Custom Rooms resolve to no mode; online rooms and Training keep theirs', () => {
    expect(resolveMissionModeFromMatch('FreeToPlay', 0)).toBe(
      MissionMode.DRIFT_CLUB,
    );
    expect(resolveMissionModeFromMatch('DriftDual', 0, false)).toBe(
      MissionMode.DRIFT_DUEL,
    );
    expect(resolveMissionModeFromMatch('Eliminate', null)).toBe(
      MissionMode.ELIMINATION,
    );
    expect(resolveMissionModeFromMatch('FreeToPlay', 3)).toBe(
      MissionMode.TRAINING,
    );
    expect(resolveMissionModeFromMatch('FreeToPlay', 1)).toBeNull();
    expect(resolveMissionModeFromMatch('DriftDual', 2)).toBeNull();
    expect(resolveMissionModeFromMatch('Eliminate', 0, true)).toBeNull();
  });

  it('skips unknown modes', async () => {
    const res = await service.applyForSettledMatch({
      userId: 'u1',
      gameModeIdentity: 'UnknownMode',
      roomType: 0,
      position: 1,
      dnfReason: 0,
      finishTimeSec: 60,
      driftScore: 0,
      topSpeed: 0,
      highestSingleDriftScore: 0,
    });
    expect(res.missionPopUp).toEqual([]);
    expect(boardService.syncActiveWindow).not.toHaveBeenCalled();
  });
});
