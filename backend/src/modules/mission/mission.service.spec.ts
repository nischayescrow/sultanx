import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { MissionService } from './mission.service';
import { MissionRepository } from './repositories/mission.repository';
import { GameDataService } from '../gameData/gameData.service';
import { SeasonService } from '../season/season.service';
import { RedisService } from '../redis/redis.service';
import {
  MissionMatchType,
  MissionMode,
  MissionTaskType,
  MissionType,
} from './types/mission.type';

describe('MissionService', () => {
  let service: MissionService;

  const mockRepo = {
    findById: jest.fn(),
    findBySeasonAndMissionId: jest.fn(),
    findBySeasonId: jest.fn(),
    findActive: jest.fn(),
    findAll: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };

  const mockGameData = {
    findById: jest.fn().mockResolvedValue({ data: { _id: 'r1' } }),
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

  const createDto = {
    missionId: 101,
    seasonId: 1,
    type: MissionType.DAILY,
    taskType: MissionTaskType.SR1,
    mode: MissionMode.DRIFT_CLUB,
    matchType: MissionMatchType.CUMULATIVE,
    target: 10,
    missionText: { en: 'Play' },
    rewardId: '507f1f77bcf86cd799439011',
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MissionService,
        { provide: MissionRepository, useValue: mockRepo },
        { provide: GameDataService, useValue: mockGameData },
        { provide: SeasonService, useValue: mockSeason },
        { provide: RedisService, useValue: mockRedis },
      ],
    }).compile();

    service = module.get(MissionService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findById', () => {
    it('caches mission documents', async () => {
      const doc = { _id: 'm1', missionId: 101 };
      mockRepo.findById.mockResolvedValueOnce(doc);
      const result = await service.findById('m1');
      expect(result.data).toEqual(doc);
      expect(mockRedis.set).toHaveBeenCalledWith('mission:m1', doc);
    });
  });

  describe('create', () => {
    it('rejects duplicate season+mission', async () => {
      mockRepo.findBySeasonAndMissionId.mockResolvedValueOnce({ _id: 'x' });
      await expect(service.create(createDto as any)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('creates and invalidates season list cache', async () => {
      mockRepo.findBySeasonAndMissionId.mockResolvedValueOnce(null);
      mockRepo.create.mockResolvedValueOnce({ _id: 'm1', ...createDto });

      await service.create(createDto as any);
      expect(mockRedis.del).toHaveBeenCalledWith('mission:list:active');
      expect(mockRedis.del).toHaveBeenCalledWith('mission:list:season:1');
    });
  });

  describe('deleteById', () => {
    it('invalidates caches', async () => {
      mockRepo.delete.mockResolvedValueOnce({ _id: 'm1', seasonId: 2 });
      await service.deleteById('m1');
      expect(mockRedis.del).toHaveBeenCalledWith('mission:m1');
      expect(mockRedis.del).toHaveBeenCalledWith('mission:list:season:2');
    });
  });
});
