import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { MissionProgressService } from './mission-progress.service';
import { MissionProgressRepository } from './repositories/mission-progress.repository';
import { SeasonService } from '../season/season.service';
import { RedisService } from '../redis/redis.service';
import { MissionService } from '../mission/mission.service';
import {
  MissionProgressStatus,
  MissionType,
} from '../mission/types/mission.type';

describe('MissionProgressService', () => {
  let service: MissionProgressService;

  const mockRepo = {
    findById: jest.fn(),
    findByUserId: jest.fn(),
    findByUserAndSeason: jest.fn(),
    findAll: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    replaceProgress: jest.fn(),
    upsertProgressItem: jest.fn(),
    updateProgressItemStatus: jest.fn(),
    updateProgressItemStatuses: jest.fn(),
    delete: jest.fn(),
  };

  const mockSeason = {
    findBySeasonId: jest.fn().mockResolvedValue({ data: { seasonId: 1 } }),
  };

  const mockRedis = {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
    delPattern: jest.fn().mockResolvedValue(undefined),
  };

  const mockMission = {
    findBySeasonId: jest.fn().mockResolvedValue({
      data: [{ missionId: 1 }, { missionId: 2 }],
    }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockMission.findBySeasonId.mockResolvedValue({
      data: [{ missionId: 1 }, { missionId: 2 }],
    });
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MissionProgressService,
        { provide: MissionProgressRepository, useValue: mockRepo },
        { provide: SeasonService, useValue: mockSeason },
        { provide: RedisService, useValue: mockRedis },
        { provide: MissionService, useValue: mockMission },
      ],
    }).compile();

    service = module.get(MissionProgressService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findByUserAndSeason', () => {
    it('throws NotFound when missing', async () => {
      mockRepo.findByUserAndSeason.mockResolvedValueOnce(null);
      await expect(
        service.findByUserAndSeason('u1', 1),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('caches full doc but returns progress without deleted/inactive missions', async () => {
      const doc = {
        _id: 'p1',
        userId: 'u1',
        seasonId: 1,
        progress: [
          { missionId: 1, type: MissionType.DAILY, count: 3 },
          { missionId: 99, type: MissionType.DAILY, count: 7 },
          { missionId: 2, type: MissionType.WEEKLY, count: 1 },
        ],
      };
      mockRepo.findByUserAndSeason.mockResolvedValueOnce(doc);
      const result = await service.findByUserAndSeason('u1', 1);
      expect(result.data.progress.map((p) => p.missionId)).toEqual([1, 2]);
      expect(mockRedis.set).toHaveBeenCalledWith(
        'missionProgress:user:u1:season:1',
        doc,
      );
      expect(mockMission.findBySeasonId).toHaveBeenCalledWith(1);
    });
  });

  describe('findByUserAndSeasonOrNull', () => {
    it('returns full progress including orphan missions for sync', async () => {
      const doc = {
        _id: 'p1',
        userId: 'u1',
        seasonId: 1,
        progress: [
          { missionId: 1, type: MissionType.DAILY, count: 3 },
          { missionId: 99, type: MissionType.DAILY, count: 7 },
        ],
      };
      mockRepo.findByUserAndSeason.mockResolvedValueOnce(doc);
      const result = await service.findByUserAndSeasonOrNull('u1', 1);
      expect(result?.progress).toHaveLength(2);
      expect(mockMission.findBySeasonId).not.toHaveBeenCalled();
    });
  });

  describe('create', () => {
    it('rejects duplicate progress for user+season', async () => {
      mockRepo.findByUserAndSeason.mockResolvedValueOnce({ _id: 'x' });
      await expect(
        service.create({ userId: 'u1', seasonId: 1 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects duplicate missionIds in progress', async () => {
      mockRepo.findByUserAndSeason.mockResolvedValueOnce(null);
      await expect(
        service.create({
          userId: 'u1',
          seasonId: 1,
          progress: [
            { missionId: 1, type: MissionType.DAILY },
            { missionId: 1, type: MissionType.WEEKLY },
          ],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('creates and write-throughs user caches', async () => {
      mockRepo.findByUserAndSeason.mockResolvedValueOnce(null);
      mockRepo.create.mockResolvedValueOnce({
        _id: 'p1',
        userId: 'u1',
        seasonId: 1,
        progress: [],
      });
      mockRepo.findByUserId.mockResolvedValueOnce([
        { _id: 'p1', userId: 'u1', seasonId: 1, progress: [] },
      ]);
      await service.create({ userId: 'u1', seasonId: 1 });
      expect(mockRedis.set).toHaveBeenCalledWith(
        'missionProgress:p1',
        expect.objectContaining({ _id: 'p1' }),
      );
      expect(mockRedis.set).toHaveBeenCalledWith(
        'missionProgress:user:u1:season:1',
        expect.objectContaining({ _id: 'p1' }),
      );
    });
  });

  describe('updateProgressItemStatus', () => {
    it('updates status and write-throughs caches', async () => {
      mockRepo.updateProgressItemStatus.mockResolvedValueOnce({
        _id: 'p1',
        userId: 'u1',
        seasonId: 1,
        progress: [],
      });
      mockRepo.findByUserId.mockResolvedValueOnce([
        { _id: 'p1', userId: 'u1', seasonId: 1, progress: [] },
      ]);

      await service.updateProgressItemStatus('p1', 101, {
        status: MissionProgressStatus.CLAIMED,
        claimedAt: new Date(),
        gameDataTrnxId: '507f1f77bcf86cd799439099',
      });

      expect(mockRepo.updateProgressItemStatus).toHaveBeenCalled();
      expect(mockRedis.set).toHaveBeenCalledWith(
        'missionProgress:p1',
        expect.objectContaining({ _id: 'p1' }),
      );
    });
  });
  describe('window sync batch (Training Exit delay)', () => {
    const doc = { _id: 'p1', userId: 'u1', seasonId: 1, progress: [] };
    const rows = [
      {
        missionId: 1,
        status: MissionProgressStatus.EXPIRED,
        expectedStatuses: [
          MissionProgressStatus.ACTIVE,
          MissionProgressStatus.COMPLETED,
        ],
      },
      {
        missionId: 2,
        status: MissionProgressStatus.EXPIRED,
        expectedStatuses: [
          MissionProgressStatus.ACTIVE,
          MissionProgressStatus.COMPLETED,
        ],
      },
    ];

    it('updateProgressItemStatuses: one repository write, then one write-through', async () => {
      mockRepo.updateProgressItemStatuses.mockResolvedValueOnce(doc);
      mockRepo.findByUserId.mockResolvedValueOnce([doc]);

      await service.updateProgressItemStatuses('p1', rows);

      expect(mockRepo.updateProgressItemStatuses).toHaveBeenCalledTimes(1);
      expect(mockRepo.updateProgressItemStatuses).toHaveBeenCalledWith(
        'p1',
        rows,
      );
      expect(mockRepo.updateProgressItemStatus).not.toHaveBeenCalled();
      expect(mockRedis.delPattern).toHaveBeenCalledTimes(1);
      expect(mockRedis.set).toHaveBeenCalledWith(
        'missionProgress:p1',
        expect.objectContaining({ _id: 'p1' }),
      );
    });

    it('writeThrough: false skips the caches until writeThrough(doc)', async () => {
      mockRepo.updateProgressItemStatuses.mockResolvedValueOnce(doc);
      mockRepo.upsertProgressItem.mockResolvedValueOnce(doc);
      mockRepo.findByUserId.mockResolvedValueOnce([doc]);

      await service.upsertProgressItem(
        'p1',
        {
          missionId: 3,
          type: MissionType.DAILY,
          count: 0,
          stateCount: 0,
          status: MissionProgressStatus.ACTIVE,
        },
        { writeThrough: false },
      );
      await service.updateProgressItemStatuses('p1', rows, {
        writeThrough: false,
      });
      expect(mockRedis.set).not.toHaveBeenCalled();
      expect(mockRedis.delPattern).not.toHaveBeenCalled();

      await service.writeThrough(doc);
      expect(mockRedis.delPattern).toHaveBeenCalledTimes(1);
      expect(mockRedis.set).toHaveBeenCalledWith(
        'missionProgress:p1',
        expect.objectContaining({ _id: 'p1' }),
      );
    });
  });
});
