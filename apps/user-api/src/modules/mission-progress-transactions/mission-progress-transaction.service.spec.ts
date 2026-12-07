import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { MissionProgressTransactionService } from './mission-progress-transaction.service';
import { MissionProgressTransactionRepository } from './repositories/mission-progress-transaction.repository';
import { MissionProgressService } from '../mission-progress/mission-progress.service';
import { MissionService } from '../mission/mission.service';
import { GameDataService } from '../gameData/gameData.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import {
  MissionDifficulty,
  MissionProgressStatus,
  MissionType,
} from '../mission/types/mission.type';
import { MissionRewardService } from '../reward-grant/mission-reward.service';

describe('MissionProgressTransactionService', () => {
  let service: MissionProgressTransactionService;

  const mockTrxnRepo = {
    findById: jest.fn(),
    findByUserId: jest.fn(),
    findByUserSeasonMission: jest.fn(),
    findAll: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    tryReserveClaim: jest.fn(),
    attachGameDataTrnxId: jest.fn(),
    releaseClaim: jest.fn(),
    markClaimed: jest.fn(),
    delete: jest.fn(),
  };

  const mockProgressService = {
    findByUserAndSeason: jest.fn(),
    updateProgressItemStatus: jest.fn(),
  };

  const mockMissionService = {
    findBySeasonAndMissionId: jest.fn(),
  };

  const mockGameDataService = {
    getGameAndAssetFullDoc: jest.fn(),
  };

  const mockGameDataTrxnService = {
    create: jest.fn(),
  };

  /** BF16 (Maulik §83 #2): the claim pays the mission RC table. */
  const mockMissionRc = {
    grantClaimedMission: jest.fn(),
  };
  const paid = (grantId: string, base = 20, granted = 21) => ({
    grantId,
    grantKey: `mission_claim_rc:${grantId}`,
    created: true,
    rc: { base, granted, transactionId: 'tx1' },
    item: null,
  });

  const userId = '507f1f77bcf86cd799439011';
  const progressId = '507f1f77bcf86cd799439012';
  const rewardId = '507f1f77bcf86cd799439013';

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MissionProgressTransactionService,
        {
          provide: MissionProgressTransactionRepository,
          useValue: mockTrxnRepo,
        },
        {
          provide: MissionProgressService,
          useValue: mockProgressService,
        },
        { provide: MissionService, useValue: mockMissionService },
        { provide: GameDataService, useValue: mockGameDataService },
        { provide: GameDataTrxnService, useValue: mockGameDataTrxnService },
        { provide: MissionRewardService, useValue: mockMissionRc },
        {
          provide: LocalizationService,
          useValue: {
            translateByI18: jest.fn((key: string) => {
              const map: Record<string, string> = {
                'common.MissionCompletedSuccessfully':
                  'Mission completed successfully!',
                'common.MissionRewardClaimedSuccessfully':
                  'Mission reward claimed successfully!',
              };
              return map[key] ?? key;
            }),
          },
        },
        {
          provide: GameSettingService,
          useValue: {
            getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
          },
        },
      ],
    }).compile();

    service = module.get(MissionProgressTransactionService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('completeMission', () => {
    it('throws when progress item missing', async () => {
      mockProgressService.findByUserAndSeason.mockResolvedValueOnce({
        data: { _id: progressId, progress: [] },
      });

      await expect(
        service.completeMission({ userId, seasonId: 1, missionId: 101 }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('returns the existing ledger when the mission is already completed', async () => {
      const ledger = {
        _id: 't1',
        status: MissionProgressStatus.COMPLETED,
      };
      mockProgressService.findByUserAndSeason.mockResolvedValueOnce({
        data: {
          _id: progressId,
          progress: [
            {
              missionId: 101,
              type: MissionType.DAILY,
              status: MissionProgressStatus.COMPLETED,
            },
          ],
        },
      });
      mockTrxnRepo.findByUserSeasonMission.mockResolvedValueOnce(ledger);

      const result = await service.completeMission({
        userId,
        seasonId: 1,
        missionId: 101,
      });

      expect(result.transaction).toBe(ledger);
      expect(mockTrxnRepo.create).not.toHaveBeenCalled();
      expect(
        mockProgressService.updateProgressItemStatus,
      ).not.toHaveBeenCalled();
    });

    it('sets COMPLETED when the ledger exists but status is still ACTIVE', async () => {
      const ledger = {
        _id: 't1',
        status: MissionProgressStatus.COMPLETED,
      };
      mockProgressService.findByUserAndSeason.mockResolvedValueOnce({
        data: {
          _id: progressId,
          progress: [
            {
              missionId: 101,
              type: MissionType.DAILY,
              status: MissionProgressStatus.ACTIVE,
              count: 5,
            },
          ],
        },
      });
      mockTrxnRepo.findByUserSeasonMission.mockResolvedValueOnce(ledger);
      mockProgressService.updateProgressItemStatus.mockResolvedValueOnce({
        _id: progressId,
      });

      await service.completeMission({
        userId,
        seasonId: 1,
        missionId: 101,
      });

      expect(mockTrxnRepo.create).not.toHaveBeenCalled();
      expect(mockProgressService.updateProgressItemStatus).toHaveBeenCalledWith(
        progressId,
        101,
        { status: MissionProgressStatus.COMPLETED },
      );
    });

    it('marks CLAIMED without a new grant when the reward id already exists', async () => {
      const grantId = '507f1f77bcf86cd799439099';
      mockProgressService.findByUserAndSeason.mockResolvedValueOnce({
        data: {
          _id: progressId,
          progress: [
            {
              missionId: 101,
              type: MissionType.DAILY,
              status: MissionProgressStatus.ACTIVE,
              count: 5,
            },
          ],
        },
      });
      mockTrxnRepo.findByUserSeasonMission.mockResolvedValueOnce({
        _id: 't1',
        status: MissionProgressStatus.COMPLETED,
        gameDataTrnxId: grantId,
      });
      mockProgressService.updateProgressItemStatus
        .mockResolvedValueOnce({ _id: progressId })
        .mockResolvedValueOnce({ _id: progressId });

      const status = await service.repairReachedMission({
        userId,
        seasonId: 1,
        missionId: 101,
      });

      expect(status).toBe(MissionProgressStatus.CLAIMED);
      expect(mockMissionRc.grantClaimedMission).not.toHaveBeenCalled();
      expect(mockTrxnRepo.tryReserveClaim).not.toHaveBeenCalled();
      expect(mockProgressService.updateProgressItemStatus).toHaveBeenCalledWith(
        progressId,
        101,
        expect.objectContaining({
          status: MissionProgressStatus.CLAIMED,
          gameDataTrnxId: grantId,
        }),
        { throwIfMissing: false },
      );
    });

    it('grants once when the ledger has no reward id', async () => {
      mockProgressService.findByUserAndSeason
        .mockResolvedValueOnce({
          data: {
            _id: progressId,
            progress: [
              {
                missionId: 101,
                type: MissionType.DAILY,
                status: MissionProgressStatus.COMPLETED,
                count: 5,
              },
            ],
          },
        })
        .mockResolvedValueOnce({
          data: {
            _id: progressId,
            progress: [
              {
                missionId: 101,
                type: MissionType.DAILY,
                status: MissionProgressStatus.COMPLETED,
                count: 5,
              },
            ],
          },
        });
      mockTrxnRepo.findByUserSeasonMission
        .mockResolvedValueOnce({
          _id: 't1',
          status: MissionProgressStatus.COMPLETED,
          gameDataTrnxId: null,
        })
        .mockResolvedValueOnce({
          _id: 't1',
          status: MissionProgressStatus.COMPLETED,
          gameDataTrnxId: null,
        });
      mockMissionService.findBySeasonAndMissionId.mockResolvedValueOnce({
        data: { missionId: 101, rewardId, isActive: true },
      });
      mockTrxnRepo.tryReserveClaim.mockResolvedValueOnce({
        _id: 't1',
        status: MissionProgressStatus.CLAIMED,
      });
      mockMissionRc.grantClaimedMission.mockResolvedValueOnce(paid('gdt1'));
      mockTrxnRepo.attachGameDataTrnxId.mockResolvedValueOnce({
        _id: 't1',
        status: MissionProgressStatus.CLAIMED,
        gameDataTrnxId: 'gdt1',
      });
      mockProgressService.updateProgressItemStatus.mockResolvedValueOnce({
        _id: progressId,
      });

      const status = await service.repairReachedMission({
        userId,
        seasonId: 1,
        missionId: 101,
      });

      expect(status).toBe(MissionProgressStatus.CLAIMED);
      expect(mockTrxnRepo.create).not.toHaveBeenCalled();
      expect(mockTrxnRepo.tryReserveClaim).toHaveBeenCalledWith(
        't1',
        expect.any(Date),
      );
      expect(mockMissionRc.grantClaimedMission).toHaveBeenCalledTimes(1);
    });

    it('creates ledger and marks progress COMPLETED', async () => {
      mockProgressService.findByUserAndSeason.mockResolvedValueOnce({
        data: {
          _id: progressId,
          progress: [
            {
              missionId: 101,
              type: MissionType.DAILY,
              status: MissionProgressStatus.ACTIVE,
            },
          ],
        },
      });
      mockTrxnRepo.findByUserSeasonMission.mockResolvedValueOnce(null);
      mockMissionService.findBySeasonAndMissionId.mockResolvedValueOnce({
        data: { missionId: 101, rewardId, isActive: true },
      });
      mockTrxnRepo.create.mockResolvedValueOnce({
        _id: 't1',
        status: MissionProgressStatus.COMPLETED,
      });
      mockProgressService.updateProgressItemStatus.mockResolvedValueOnce({
        _id: progressId,
      });

      const result = await service.completeMission({
        userId,
        seasonId: 1,
        missionId: 101,
      });

      expect(result.message).toContain('completed');
      expect(mockTrxnRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId,
          seasonId: 1,
          missionId: 101,
          rewardId,
          status: MissionProgressStatus.COMPLETED,
        }),
      );
      expect(mockProgressService.updateProgressItemStatus).toHaveBeenCalledWith(
        progressId,
        101,
        { status: MissionProgressStatus.COMPLETED },
      );
    });

    it('rejects inactive missions', async () => {
      mockProgressService.findByUserAndSeason.mockResolvedValueOnce({
        data: {
          _id: progressId,
          progress: [
            {
              missionId: 101,
              type: MissionType.DAILY,
              status: MissionProgressStatus.ACTIVE,
            },
          ],
        },
      });
      mockTrxnRepo.findByUserSeasonMission.mockResolvedValueOnce(null);
      mockMissionService.findBySeasonAndMissionId.mockResolvedValueOnce({
        data: { missionId: 101, rewardId, isActive: false },
      });

      await expect(
        service.completeMission({ userId, seasonId: 1, missionId: 101 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('claimReward', () => {
    const completedProgress = {
      data: {
        _id: progressId,
        progress: [
          {
            missionId: 101,
            type: MissionType.DAILY,
            status: MissionProgressStatus.COMPLETED,
          },
        ],
      },
    };

    it('rejects when not completed', async () => {
      mockMissionService.findBySeasonAndMissionId.mockResolvedValueOnce({
        data: { missionId: 101, rewardId, isActive: true },
      });
      mockProgressService.findByUserAndSeason.mockResolvedValueOnce({
        data: {
          _id: progressId,
          progress: [
            {
              missionId: 101,
              type: MissionType.DAILY,
              status: MissionProgressStatus.ACTIVE,
            },
          ],
        },
      });

      await expect(
        service.claimReward({ userId, seasonId: 1, missionId: 101 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects when ledger missing', async () => {
      mockMissionService.findBySeasonAndMissionId.mockResolvedValueOnce({
        data: { missionId: 101, rewardId, isActive: true },
      });
      mockProgressService.findByUserAndSeason.mockResolvedValueOnce(
        completedProgress,
      );
      mockTrxnRepo.findByUserSeasonMission.mockResolvedValueOnce(null);

      await expect(
        service.claimReward({ userId, seasonId: 1, missionId: 101 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('throws Mission do not found! when admin deleted the mission', async () => {
      mockMissionService.findBySeasonAndMissionId.mockRejectedValueOnce(
        new NotFoundException('Mission "101" not found in season "1"'),
      );

      await expect(
        service.claimReward({ userId, seasonId: 1, missionId: 101 }),
      ).rejects.toMatchObject({
        response: { message: 'Mission do not found!' },
      });
      expect(mockProgressService.findByUserAndSeason).not.toHaveBeenCalled();
    });

    it('reserves claim before grant and marks CLAIMED with gameDataTrnxId', async () => {
      mockMissionService.findBySeasonAndMissionId.mockResolvedValueOnce({
        data: { missionId: 101, rewardId, isActive: true },
      });
      mockProgressService.findByUserAndSeason.mockResolvedValueOnce(
        completedProgress,
      );
      mockTrxnRepo.findByUserSeasonMission.mockResolvedValueOnce({
        _id: 't1',
        status: MissionProgressStatus.COMPLETED,
      });
      mockTrxnRepo.tryReserveClaim.mockResolvedValueOnce({
        _id: 't1',
        status: MissionProgressStatus.CLAIMED,
      });
      mockMissionRc.grantClaimedMission.mockResolvedValueOnce(paid('gdt1'));
      mockTrxnRepo.attachGameDataTrnxId.mockResolvedValueOnce({
        _id: 't1',
        status: MissionProgressStatus.CLAIMED,
        gameDataTrnxId: 'gdt1',
      });
      mockProgressService.updateProgressItemStatus.mockResolvedValueOnce({
        _id: progressId,
      });

      const result = await service.claimReward({
        userId,
        seasonId: 1,
        missionId: 101,
      });

      expect(result.message).toContain('claimed');
      expect(result.gameDataTrnxId).toBe('gdt1');
      expect(mockTrxnRepo.tryReserveClaim).toHaveBeenCalledWith(
        't1',
        expect.any(Date),
      );
      expect(mockMissionRc.grantClaimedMission).toHaveBeenCalled();
      const reserveOrder =
        mockTrxnRepo.tryReserveClaim.mock.invocationCallOrder[0];
      const grantOrder =
        mockMissionRc.grantClaimedMission.mock.invocationCallOrder[0];
      expect(reserveOrder).toBeLessThan(grantOrder);
      expect(mockTrxnRepo.attachGameDataTrnxId).toHaveBeenCalledWith(
        't1',
        'gdt1',
      );
      expect(mockProgressService.updateProgressItemStatus).toHaveBeenCalledWith(
        progressId,
        101,
        expect.objectContaining({
          status: MissionProgressStatus.CLAIMED,
          gameDataTrnxId: 'gdt1',
        }),
        expect.objectContaining({
          expectedStatus: MissionProgressStatus.COMPLETED,
        }),
      );
    });

    it('rejects when concurrent reserve loses the race', async () => {
      mockMissionService.findBySeasonAndMissionId.mockResolvedValueOnce({
        data: { missionId: 101, rewardId, isActive: true },
      });
      mockProgressService.findByUserAndSeason.mockResolvedValueOnce(
        completedProgress,
      );
      mockTrxnRepo.findByUserSeasonMission.mockResolvedValueOnce({
        _id: 't1',
        status: MissionProgressStatus.COMPLETED,
      });
      mockTrxnRepo.tryReserveClaim.mockResolvedValueOnce(null);

      await expect(
        service.claimReward({ userId, seasonId: 1, missionId: 101 }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(mockMissionRc.grantClaimedMission).not.toHaveBeenCalled();
    });

    it('releases reserved claim when grant fails', async () => {
      mockMissionService.findBySeasonAndMissionId.mockResolvedValueOnce({
        data: { missionId: 101, rewardId, isActive: true },
      });
      mockProgressService.findByUserAndSeason.mockResolvedValueOnce(
        completedProgress,
      );
      mockTrxnRepo.findByUserSeasonMission.mockResolvedValueOnce({
        _id: 't1',
        status: MissionProgressStatus.COMPLETED,
      });
      mockTrxnRepo.tryReserveClaim.mockResolvedValueOnce({
        _id: 't1',
        status: MissionProgressStatus.CLAIMED,
      });
      mockMissionRc.grantClaimedMission.mockRejectedValueOnce(
        new Error('inventory grant failed'),
      );
      mockTrxnRepo.releaseClaim.mockResolvedValueOnce({
        _id: 't1',
        status: MissionProgressStatus.COMPLETED,
      });

      await expect(
        service.claimReward({ userId, seasonId: 1, missionId: 101 }),
      ).rejects.toThrow('inventory grant failed');
      expect(mockTrxnRepo.releaseClaim).toHaveBeenCalledWith('t1');
      expect(mockTrxnRepo.attachGameDataTrnxId).not.toHaveBeenCalled();
    });

    it('pays the table RC for the mission (cadence, difficulty, completion day), not the rewardId item', async () => {
      const completedAt = new Date('2027-01-15T22:30:00Z'); // 16 Jan Riyadh
      mockMissionService.findBySeasonAndMissionId.mockResolvedValueOnce({
        data: {
          missionId: 101,
          rewardId,
          isActive: true,
          type: MissionType.WEEKLY,
          difficulty: MissionDifficulty.HARD,
        },
      });
      mockProgressService.findByUserAndSeason.mockResolvedValueOnce(
        completedProgress,
      );
      mockTrxnRepo.findByUserSeasonMission.mockResolvedValueOnce({
        _id: 't1',
        status: MissionProgressStatus.COMPLETED,
        completedAt,
      });
      mockTrxnRepo.tryReserveClaim.mockResolvedValueOnce({ _id: 't1' });
      mockMissionRc.grantClaimedMission.mockResolvedValueOnce(
        paid('507f1f77bcf86cd799439099', 80, 84),
      );
      mockTrxnRepo.attachGameDataTrnxId.mockResolvedValueOnce({ _id: 't1' });
      mockProgressService.updateProgressItemStatus.mockResolvedValueOnce({
        _id: progressId,
      });

      const result = await service.claimReward({
        userId,
        seasonId: 1,
        missionId: 101,
      });

      expect(mockMissionRc.grantClaimedMission).toHaveBeenCalledWith(userId, {
        seasonId: 1,
        missionId: 101,
        type: MissionType.WEEKLY,
        difficulty: MissionDifficulty.HARD,
        completedAt,
      });
      expect(mockGameDataService.getGameAndAssetFullDoc).not.toHaveBeenCalled();
      expect(mockGameDataTrxnService.create).not.toHaveBeenCalled();
      expect(result.rc).toEqual({ base: 80, granted: 84 });
      expect(result.gameDataTrnxId).toBe('507f1f77bcf86cd799439099');
      expect(mockTrxnRepo.attachGameDataTrnxId).toHaveBeenCalledWith(
        't1',
        '507f1f77bcf86cd799439099',
      );
    });

    it('rejects double claim', async () => {
      mockMissionService.findBySeasonAndMissionId.mockResolvedValueOnce({
        data: { missionId: 101, rewardId, isActive: true },
      });
      mockProgressService.findByUserAndSeason.mockResolvedValueOnce({
        data: {
          _id: progressId,
          progress: [
            {
              missionId: 101,
              type: MissionType.DAILY,
              status: MissionProgressStatus.CLAIMED,
            },
          ],
        },
      });

      await expect(
        service.claimReward({ userId, seasonId: 1, missionId: 101 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
